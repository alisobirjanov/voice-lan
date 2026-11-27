import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

/**
 * Мост к сетевому транспорту на Rust (src-tauri/src/lib.rs). Единственное
 * место с @tauri-apps/api: стор получает NetPort и не знает про Tauri, поэтому
 * его можно проверить в тестах на поддельной сети.
 */

export interface NetInfo {
  tcpPort: number
  hostname: string
  username: string
  /** Сеть не поднялась (обычно — приложение уже запущено на этом ПК). */
  error: NetError | null
}

/** Код от Rust; фразу на языке пользователя собирает окно. */
export interface NetError {
  code: 'udp-port-busy' | 'tcp-failed'
  port: number
  detail: string
}

export interface NetPort {
  info(): Promise<NetInfo>
  /** Новый пакет «я тут»: уходит сразу и дальше повторяется раз в секунду. */
  announce(payload: string): void
  send(ip: string, port: number, payload: string): void
  listen(
    onAnnounce: (ip: string, data: string) => void,
    onMessage: (ip: string, data: string) => void
  ): Promise<void>
}

interface Incoming {
  ip: string
  data: string
}

// Вызовы invoke выстраиваются в одну цепочку: так offer гарантированно попадает
// в очередь отправки раньше своих ICE-кандидатов.
let chain: Promise<unknown> = Promise.resolve()
function serial(cmd: string, args: Record<string, unknown>): void {
  chain = chain.then(() => invoke(cmd, args)).catch(() => {})
}

export const tauriNet: NetPort = {
  info: () => invoke<NetInfo>('net_info'),
  announce: (payload) => serial('net_announce', { payload }),
  send: (ip, port, payload) => serial('net_send', { ip, port, payload }),
  async listen(onAnnounce, onMessage) {
    await listen<Incoming>('net-announce', (e) => onAnnounce(e.payload.ip, e.payload.data))
    await listen<Incoming>('net-message', (e) => onMessage(e.payload.ip, e.payload.data))
  }
}
