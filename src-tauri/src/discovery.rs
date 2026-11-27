//! Обнаружение ПК в локальной сети: широковещательный UDP.
//!
//! Каждое приложение раз в секунду рассылает свой пакет «я тут» на
//! широковещательный адрес каждой своей сетевой карты (порт 47800) и слушает
//! тот же порт. Содержимое пакета для Rust непрозрачно — это JSON, который
//! собирает и разбирает фронт (src/lib/voice/protocol.ts). Rust только
//! доставляет: «разослать вот это» и «пришло вот это с такого-то IP».

use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

pub const DISCOVERY_PORT: u16 = 47800;
/// Пакет «я тут» ~200 байт; всё крупнее — мусор, не наш протокол.
pub const MAX_DATAGRAM: usize = 2048;
const ANNOUNCE_EVERY: Duration = Duration::from_secs(1);

pub struct Discovery {
    payload_tx: Sender<String>,
}

impl Discovery {
    /// Новый пакет «я тут»: уходит немедленно и дальше повторяется раз в секунду.
    pub fn announce(&self, payload: String) -> Result<(), String> {
        if payload.len() > MAX_DATAGRAM {
            return Err(format!("announce too large: {} bytes", payload.len()));
        }
        self.payload_tx
            .send(payload)
            .map_err(|_| "discovery thread stopped".to_string())
    }
}

/// Занять UDP-порт и запустить два потока: приём чужих пакетов и рассылку своего.
/// Ошибка привязки к порту означает, что приложение уже запущено на этом ПК.
pub fn start(
    port: u16,
    on_packet: impl Fn(IpAddr, String) + Send + 'static,
) -> io::Result<Discovery> {
    let socket = UdpSocket::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, port)))?;
    socket.set_broadcast(true)?;

    let rx_socket = socket.try_clone()?;
    thread::spawn(move || {
        let mut buf = [0u8; MAX_DATAGRAM];
        loop {
            match rx_socket.recv_from(&mut buf) {
                Ok((n, from)) => {
                    if let Ok(text) = std::str::from_utf8(&buf[..n]) {
                        on_packet(from.ip(), text.to_string());
                    }
                }
                // Windows отдаёт WSAECONNRESET на UDP после ICMP «порт закрыт» —
                // это не повод останавливать приём.
                Err(_) => thread::sleep(Duration::from_millis(50)),
            }
        }
    });

    let (payload_tx, payload_rx) = mpsc::channel::<String>();
    thread::spawn(move || {
        let mut current: Option<String> = None;
        loop {
            match payload_rx.recv_timeout(ANNOUNCE_EVERY) {
                Ok(p) => current = Some(p),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            if let Some(p) = &current {
                for target in broadcast_targets(&local_ipv4s()) {
                    let _ = socket.send_to(p.as_bytes(), SocketAddr::from((target, port)));
                }
            }
        }
    });

    Ok(Discovery { payload_tx })
}

/// IPv4-адреса и маски сетевых карт, кроме loopback.
fn local_ipv4s() -> Vec<(Ipv4Addr, Ipv4Addr)> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| !i.is_loopback())
        .filter_map(|i| match i.addr {
            if_addrs::IfAddr::V4(v4) => Some((v4.ip, v4.netmask)),
            _ => None,
        })
        .collect()
}

/// Куда рассылать: направленный broadcast каждой сети (192.168.1.255 для
/// 192.168.1.x/24) плюс общий 255.255.255.255. Общего мало: Windows отправляет
/// его только через одну карту, и при VirtualBox/VPN это часто не та сеть.
pub fn broadcast_targets(ifaces: &[(Ipv4Addr, Ipv4Addr)]) -> Vec<Ipv4Addr> {
    let mut out = Vec::new();
    for (ip, mask) in ifaces {
        if ip.is_link_local() {
            continue;
        }
        let bcast = Ipv4Addr::from(u32::from(*ip) | !u32::from(*mask));
        if !out.contains(&bcast) {
            out.push(bcast);
        }
    }
    if !out.contains(&Ipv4Addr::BROADCAST) {
        out.push(Ipv4Addr::BROADCAST);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn ip(s: &str) -> Ipv4Addr {
        s.parse().unwrap()
    }

    #[test]
    fn directed_broadcast_per_interface_plus_global() {
        let got = broadcast_targets(&[
            (ip("192.168.1.42"), ip("255.255.255.0")),
            (ip("10.0.5.7"), ip("255.255.0.0")),
        ]);
        assert_eq!(
            got,
            vec![ip("192.168.1.255"), ip("10.0.255.255"), ip("255.255.255.255")]
        );
    }

    #[test]
    fn same_subnet_twice_and_link_local_are_skipped() {
        let got = broadcast_targets(&[
            (ip("192.168.1.42"), ip("255.255.255.0")),
            (ip("192.168.1.43"), ip("255.255.255.0")),
            (ip("169.254.10.1"), ip("255.255.0.0")),
        ]);
        assert_eq!(got, vec![ip("192.168.1.255"), ip("255.255.255.255")]);
    }

    #[test]
    fn no_interfaces_still_has_global_broadcast() {
        assert_eq!(broadcast_targets(&[]), vec![Ipv4Addr::BROADCAST]);
    }

    #[test]
    fn receives_packet_and_reports_sender_ip() {
        // Порт 0 нельзя (рассылка идёт на тот же порт) — берём свободный.
        let port = UdpSocket::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let (tx, rx) = mpsc::channel();
        let _d = start(port, move |from, text| {
            let _ = tx.send((from, text));
        })
        .unwrap();
        let sender = UdpSocket::bind("127.0.0.1:0").unwrap();
        sender.send_to(b"{\"hello\":1}", ("127.0.0.1", port)).unwrap();
        let (from, text) = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(from, IpAddr::V4(Ipv4Addr::LOCALHOST));
        assert_eq!(text, "{\"hello\":1}");
    }

    #[test]
    fn own_broadcast_goes_out_through_real_interfaces_and_comes_back() {
        // Проверяет настоящую рассылку: широковещательный пакет возвращается
        // и отправителю, поэтому фронт отбрасывает свои пакеты по id.
        let port = UdpSocket::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let (tx, rx) = mpsc::channel();
        let d = start(port, move |_, text| {
            let _ = tx.send(text);
        })
        .unwrap();
        d.announce("{\"me\":1}".into()).unwrap();
        let text = rx.recv_timeout(Duration::from_secs(3)).unwrap();
        assert_eq!(text, "{\"me\":1}");
    }

    #[test]
    fn second_instance_on_same_port_fails() {
        let port = UdpSocket::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let _first = start(port, |_, _| {}).unwrap();
        assert!(start(port, |_, _| {}).is_err());
    }

    #[test]
    fn oversized_announce_is_rejected() {
        let port = UdpSocket::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let d = start(port, |_, _| {}).unwrap();
        assert!(d.announce("x".repeat(MAX_DATAGRAM + 1)).is_err());
        assert!(d.announce("{}".into()).is_ok());
    }
}
