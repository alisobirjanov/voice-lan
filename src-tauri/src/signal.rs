//! Прямые сообщения между ПК: TCP, одно JSON-сообщение на строку.
//!
//! Через этот канал идут приглашения в пати и служебные сообщения WebRTC
//! (offer/answer/ICE). TCP, а не UDP: потерянный offer WebRTC сам не
//! переотправляется, и звук бы не установился.
//!
//! Приём: слушатель на свободном порту (его номер уходит в пакете «я тут»),
//! каждое входящее соединение читается в своём потоке.
//! Отправка: на каждый адрес — свой поток с очередью. Очередь сохраняет порядок
//! (ICE-кандидат не обгонит offer), соединение открывается при первой отправке
//! и переиспользуется; при обрыве — одна попытка переподключиться.

use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

/// SDP с правкой Opus — единицы килобайт; 64 КБ с запасом.
pub const MAX_LINE: usize = 64 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(2);
const WRITE_TIMEOUT: Duration = Duration::from_secs(3);
/// Порт у приложения новый при каждом запуске, поэтому адреса копятся.
/// Дошли до предела — забываем все очереди (их потоки дописывают и выходят).
const MAX_SENDERS: usize = 64;

pub struct Signal {
    pub port: u16,
    senders: Mutex<HashMap<SocketAddr, Sender<String>>>,
}

impl Signal {
    /// Поставить сообщение в очередь на адрес. Не блокирует.
    pub fn send(&self, to: SocketAddr, line: String) -> Result<(), String> {
        if line.len() > MAX_LINE || line.contains('\n') {
            return Err("message too large or contains a newline".into());
        }
        let mut senders = self.senders.lock().map_err(|_| "lock poisoned")?;
        if let Some(tx) = senders.get(&to) {
            match tx.send(line) {
                Ok(()) => return Ok(()),
                // Поток очереди умер — заводим новый ниже.
                Err(mpsc::SendError(back)) => {
                    senders.remove(&to);
                    return spawn_sender(&mut senders, to, back);
                }
            }
        }
        if senders.len() >= MAX_SENDERS {
            senders.clear();
        }
        spawn_sender(&mut senders, to, line)
    }
}

fn spawn_sender(
    senders: &mut HashMap<SocketAddr, Sender<String>>,
    to: SocketAddr,
    first: String,
) -> Result<(), String> {
    let (tx, rx) = mpsc::channel::<String>();
    tx.send(first).map_err(|_| "channel closed")?;
    senders.insert(to, tx);
    thread::spawn(move || {
        let mut stream: Option<TcpStream> = None;
        // Цикл кончается, когда все Sender для адреса выброшены и очередь пуста.
        for line in rx {
            for _attempt in 0..2 {
                // Получатель закрыл соединение — запись «прошла бы» в буфер ОС
                // и потерялась. Проверяем до записи.
                if stream.as_ref().is_some_and(|s| !is_alive(s)) {
                    stream = None;
                }
                if stream.is_none() {
                    stream = connect(to).ok();
                }
                let Some(s) = stream.as_mut() else { break };
                let mut framed = line.clone().into_bytes();
                framed.push(b'\n');
                if s.write_all(&framed).is_ok() {
                    break;
                }
                stream = None;
            }
        }
    });
    Ok(())
}

/// Получатель в наше исходящее соединение ничего не пишет, поэтому прочитать
/// из него можно только «закрыто» (0 байт) или «пока пусто» (WouldBlock).
fn is_alive(s: &TcpStream) -> bool {
    if s.set_nonblocking(true).is_err() {
        return false;
    }
    let mut b = [0u8; 1];
    let alive = matches!(s.peek(&mut b), Err(e) if e.kind() == io::ErrorKind::WouldBlock);
    s.set_nonblocking(false).is_ok() && alive
}

fn connect(to: SocketAddr) -> io::Result<TcpStream> {
    let s = TcpStream::connect_timeout(&to, CONNECT_TIMEOUT)?;
    s.set_nodelay(true)?;
    s.set_write_timeout(Some(WRITE_TIMEOUT))?;
    Ok(s)
}

/// Открыть слушатель на свободном порту и принимать сообщения.
pub fn start(on_message: impl Fn(IpAddr, String) + Send + Sync + 'static) -> io::Result<Signal> {
    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0)))?;
    let port = listener.local_addr()?.port();
    let on_message = Arc::new(on_message);
    thread::spawn(move || {
        for conn in listener.incoming() {
            let Ok(stream) = conn else { continue };
            let Ok(peer) = stream.peer_addr() else { continue };
            let on_message = on_message.clone();
            thread::spawn(move || {
                let mut reader = BufReader::new(stream);
                while let Ok(Some(line)) = read_line_limited(&mut reader, MAX_LINE) {
                    if !line.is_empty() {
                        on_message(peer.ip(), line);
                    }
                }
            });
        }
    });
    Ok(Signal {
        port,
        senders: Mutex::new(HashMap::new()),
    })
}

/// Одна строка без `\n`. `Ok(None)` — соединение закрыто. Строка длиннее
/// `max` или не UTF-8 — ошибка (соединение бросаем: протокол не наш).
pub fn read_line_limited(reader: &mut impl BufRead, max: usize) -> io::Result<Option<String>> {
    let mut buf = Vec::new();
    let n = reader
        .by_ref()
        .take(max as u64 + 1)
        .read_until(b'\n', &mut buf)?;
    if n == 0 {
        return Ok(None);
    }
    if buf.last() == Some(&b'\n') {
        buf.pop();
        if buf.last() == Some(&b'\r') {
            buf.pop();
        }
    } else if buf.len() > max {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "line too long"));
    }
    String::from_utf8(buf)
        .map(Some)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "not utf-8"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn reads_lines_in_order_then_eof() {
        let mut r = Cursor::new(b"one\ntwo\r\nlast".to_vec());
        assert_eq!(read_line_limited(&mut r, 100).unwrap().as_deref(), Some("one"));
        assert_eq!(read_line_limited(&mut r, 100).unwrap().as_deref(), Some("two"));
        assert_eq!(read_line_limited(&mut r, 100).unwrap().as_deref(), Some("last"));
        assert_eq!(read_line_limited(&mut r, 100).unwrap(), None);
    }

    #[test]
    fn line_longer_than_limit_is_an_error() {
        let mut r = Cursor::new(b"0123456789\n".to_vec());
        assert!(read_line_limited(&mut r, 5).is_err());
    }

    #[test]
    fn line_exactly_at_limit_is_fine() {
        let mut r = Cursor::new(b"12345\n".to_vec());
        assert_eq!(read_line_limited(&mut r, 5).unwrap().as_deref(), Some("12345"));
    }

    #[test]
    fn delivers_messages_in_order_between_two_instances() {
        let (tx, rx) = mpsc::channel();
        let receiver = start(move |from, line| {
            let _ = tx.send((from, line));
        })
        .unwrap();
        let sender = start(|_, _| {}).unwrap();
        let to = SocketAddr::from((Ipv4Addr::LOCALHOST, receiver.port));
        for i in 0..50 {
            sender.send(to, format!("{{\"n\":{i}}}")).unwrap();
        }
        for i in 0..50 {
            let (from, line) = rx.recv_timeout(Duration::from_secs(3)).unwrap();
            assert_eq!(from, IpAddr::V4(Ipv4Addr::LOCALHOST));
            assert_eq!(line, format!("{{\"n\":{i}}}"));
        }
    }

    #[test]
    fn reconnects_after_receiver_restart_on_same_port() {
        // Получатель закрыл соединение (перезапуск) — следующая отправка
        // открывает новое и доходит.
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let sender = start(|_, _| {}).unwrap();
        let to = SocketAddr::from((Ipv4Addr::LOCALHOST, port));

        sender.send(to, "first".into()).unwrap();
        let (conn, _) = listener.accept().unwrap();
        let mut r = BufReader::new(conn);
        assert_eq!(read_line_limited(&mut r, 100).unwrap().as_deref(), Some("first"));
        drop(r); // обрыв со стороны получателя

        // Первая запись после обрыва может «пройти» в буфер ОС — шлём, пока
        // не придёт новое соединение.
        listener.set_nonblocking(true).unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let conn = loop {
            sender.send(to, "again".into()).unwrap();
            thread::sleep(Duration::from_millis(100));
            if let Ok((c, _)) = listener.accept() {
                break c;
            }
            assert!(std::time::Instant::now() < deadline, "no reconnect");
        };
        conn.set_nonblocking(false).unwrap();
        let mut r = BufReader::new(conn);
        assert_eq!(read_line_limited(&mut r, 100).unwrap().as_deref(), Some("again"));
    }

    #[test]
    fn rejects_newline_and_oversized() {
        let s = start(|_, _| {}).unwrap();
        let to = SocketAddr::from((Ipv4Addr::LOCALHOST, s.port));
        assert!(s.send(to, "a\nb".into()).is_err());
        assert!(s.send(to, "x".repeat(MAX_LINE + 1)).is_err());
    }
}
