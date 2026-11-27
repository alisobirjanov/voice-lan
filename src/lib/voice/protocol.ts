/**
 * Протокол LAN Voice, версия 1. Два вида строк (JSON):
 *  - пакет «я тут» (Announce) — UDP broadcast раз в секунду, см. src-tauri/src/discovery.rs;
 *  - прямое сообщение (Message) — TCP напрямую на ip:port из пакета, см. src-tauri/src/signal.rs.
 * Всё, что не разбирается, молча выбрасывается: в сети могут быть чужие пакеты.
 */

export const PROTOCOL_VERSION = 1
export const APP_TAG = 'lan-voice'
/**
 * Не прислал пакет за это время — ушёл из сети и из пати. Пакеты раз в
 * секунду, проверка раз в секунду: ПК пропадает через 4–5 с.
 */
export const PEER_TTL_MS = 4_000
export const PARTY_MAX = 6
export const INVITE_TTL_MS = 30_000
export const NICK_MAX = 24

export interface Announce {
  v: 1
  app: typeof APP_TAG
  id: string
  nick: string
  host: string
  /** TCP-порт для прямых сообщений. */
  port: number
  /** Номер пати или null. */
  party: string | null
  muted: boolean
}

export type MessageBody =
  | { t: 'invite'; party: string }
  | { t: 'invite-reply'; party: string; status: 'declined' | 'busy' }
  | { t: 'invite-cancel'; party: string }
  | { t: 'rtc-offer'; party: string; sdp: RTCSessionDescriptionInit }
  | { t: 'rtc-answer'; party: string; sdp: RTCSessionDescriptionInit }
  | { t: 'rtc-ice'; party: string; candidate: RTCIceCandidateInit | null }

export type Message = { v: 1; from: string } & MessageBody

const isStr = (x: unknown, max: number): x is string =>
  typeof x === 'string' && x.length > 0 && x.length <= max

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text)
    return isObj(v) ? v : null
  } catch {
    return null
  }
}

export function parseAnnounce(text: string): Announce | null {
  const o = parseJson(text)
  if (!o || o.v !== PROTOCOL_VERSION || o.app !== APP_TAG) return null
  if (!isStr(o.id, 64) || !isStr(o.nick, NICK_MAX) || typeof o.host !== 'string')
    return null
  if (o.host.length > 64) return null
  if (!Number.isInteger(o.port) || (o.port as number) < 1 || (o.port as number) > 65535)
    return null
  if (o.party !== null && !isStr(o.party, 64)) return null
  if (typeof o.muted !== 'boolean') return null
  return {
    v: 1,
    app: APP_TAG,
    id: o.id,
    nick: o.nick,
    host: o.host,
    port: o.port as number,
    party: o.party,
    muted: o.muted
  }
}

function parseSdp(x: unknown, type: 'offer' | 'answer'): RTCSessionDescriptionInit | null {
  if (!isObj(x) || x.type !== type || typeof x.sdp !== 'string') return null
  return { type, sdp: x.sdp }
}

function parseCandidate(x: unknown): RTCIceCandidateInit | null | undefined {
  if (x === null) return null
  if (!isObj(x) || typeof x.candidate !== 'string') return undefined
  return {
    candidate: x.candidate,
    sdpMid: typeof x.sdpMid === 'string' ? x.sdpMid : null,
    sdpMLineIndex: typeof x.sdpMLineIndex === 'number' ? x.sdpMLineIndex : null
  }
}

export function parseMessage(text: string): Message | null {
  const o = parseJson(text)
  if (!o || o.v !== PROTOCOL_VERSION || !isStr(o.from, 64) || !isStr(o.party, 64))
    return null
  const base = { v: 1 as const, from: o.from, party: o.party }
  switch (o.t) {
    case 'invite':
    case 'invite-cancel':
      return { ...base, t: o.t }
    case 'invite-reply':
      if (o.status !== 'declined' && o.status !== 'busy') return null
      return { ...base, t: 'invite-reply', status: o.status }
    case 'rtc-offer':
    case 'rtc-answer': {
      const sdp = parseSdp(o.sdp, o.t === 'rtc-offer' ? 'offer' : 'answer')
      return sdp ? { ...base, t: o.t, sdp } : null
    }
    case 'rtc-ice': {
      const candidate = parseCandidate(o.candidate)
      return candidate === undefined ? null : { ...base, t: 'rtc-ice', candidate }
    }
    default:
      return null
  }
}

/** Ник: обрезать пробелы и длину. Пустой — null (нужно ввести). */
export function cleanNick(raw: string): string | null {
  const nick = raw.trim().replace(/\s+/g, ' ').slice(0, NICK_MAX)
  return nick.length > 0 ? nick : null
}
