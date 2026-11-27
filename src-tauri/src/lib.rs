mod discovery;
mod signal;

use std::net::{IpAddr, SocketAddr};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

/// Сетевой транспорт приложения. Логики пати здесь нет — она во фронте
/// (src/lib/voice); Rust только рассылает и доставляет строки.
struct Net {
    discovery: Option<discovery::Discovery>,
    signal: Option<signal::Signal>,
    /// Почему сеть не поднялась (обычно: приложение уже запущено на этом ПК).
    error: Option<NetError>,
}

/// Код ошибки сети; фразу на языке пользователя собирает окно.
#[derive(Clone, Serialize)]
struct NetError {
    /// `udp-port-busy` | `tcp-failed`
    code: &'static str,
    /// Какой порт (для `udp-port-busy`).
    port: u16,
    /// Код системной ошибки («os error 10048»). Не текст: Windows пишет его на
    /// своём языке, и в узбекском/английском окне он оказался бы русским.
    detail: String,
}

fn os_detail(e: &std::io::Error) -> String {
    e.raw_os_error()
        .map(|code| format!("os error {code}"))
        .unwrap_or_else(|| format!("{:?}", e.kind()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NetInfo {
    tcp_port: u16,
    hostname: String,
    username: String,
    error: Option<NetError>,
}

/// Событие в окно: пакет «я тут» (`net-announce`) или прямое сообщение (`net-message`).
#[derive(Clone, Serialize)]
struct Incoming {
    ip: String,
    data: String,
}

fn emitter(app: &AppHandle, event: &'static str) -> impl Fn(IpAddr, String) + Send + Sync + 'static {
    let app = app.clone();
    move |ip, data| {
        let _ = app.emit(event, Incoming { ip: ip.to_string(), data });
    }
}

fn start_net(app: &AppHandle) -> Net {
    let discovery = discovery::start(discovery::DISCOVERY_PORT, emitter(app, "net-announce"));
    let signal = signal::start(emitter(app, "net-message"));
    let error = match (&discovery, &signal) {
        (Err(e), _) => Some(NetError {
            code: "udp-port-busy",
            port: discovery::DISCOVERY_PORT,
            detail: os_detail(e),
        }),
        (_, Err(e)) => Some(NetError {
            code: "tcp-failed",
            port: 0,
            detail: os_detail(e),
        }),
        _ => None,
    };
    Net {
        discovery: discovery.ok(),
        signal: signal.ok(),
        error,
    }
}

#[tauri::command]
fn net_info(net: State<Net>) -> NetInfo {
    NetInfo {
        tcp_port: net.signal.as_ref().map(|s| s.port).unwrap_or(0),
        hostname: std::env::var("COMPUTERNAME").unwrap_or_default(),
        username: std::env::var("USERNAME").unwrap_or_default(),
        error: net.error.clone(),
    }
}

#[tauri::command]
fn net_announce(net: State<Net>, payload: String) -> Result<(), String> {
    match &net.discovery {
        Some(d) => d.announce(payload),
        None => Err("discovery is not running".into()),
    }
}

#[tauri::command]
fn net_send(net: State<Net>, ip: String, port: u16, payload: String) -> Result<(), String> {
    let ip: IpAddr = ip.parse().map_err(|_| format!("bad ip: {ip}"))?;
    match &net.signal {
        Some(s) => s.send(SocketAddr::new(ip, port), payload),
        None => Err("signal is not running".into()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Проверка и установка обновлений — из окна (src/stores/update.ts):
        // там видно, в пати ли человек.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let net = start_net(app.handle());
            app.manage(net);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![net_info, net_announce, net_send])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
