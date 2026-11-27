import { type Announce, PEER_TTL_MS } from './protocol'

/**
 * Таблица «кто в сети»: последний пакет «я тут» от каждого приложения + когда
 * он пришёл. Чистые функции без сети и таймеров — их вызывает стор.
 */

export interface Peer extends Announce {
  /** Откуда пришёл пакет — на этот адрес шлём прямые сообщения. */
  ip: string
  seenAt: number
}

export type PeerTable = ReadonlyMap<string, Peer>

export function upsertPeer(
  table: PeerTable,
  a: Announce,
  ip: string,
  now: number
): PeerTable {
  const next = new Map(table)
  next.set(a.id, { ...a, ip, seenAt: now })
  return next
}

/** Убрать молчащих дольше PEER_TTL_MS. Ничего не ушло — та же таблица. */
export function prunePeers(table: PeerTable, now: number): PeerTable {
  let next: Map<string, Peer> | null = null
  for (const [id, p] of table) {
    if (now - p.seenAt <= PEER_TTL_MS) continue
    next ??= new Map(table)
    next.delete(id)
  }
  return next ?? table
}

/** Другие ПК, которые объявляют этот номер пати (себя таблица не содержит). */
export function partyPeers(table: PeerTable, party: string | null): Peer[] {
  if (party == null) return []
  return [...table.values()]
    .filter((p) => p.party === party)
    .sort(byNick)
}

export function partyCount(table: PeerTable, party: string | null): number {
  if (party == null) return 0
  let n = 0
  for (const p of table.values()) if (p.party === party) n++
  return n
}

/**
 * Одинаковы ли таблицы для экрана (всё, кроме времени пакета). Пакеты идут
 * раз в секунду от каждого ПК — перерисовывать список на каждый незачем.
 */
export function sameVisible(a: PeerTable, b: PeerTable): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  for (const [id, p] of a) {
    const q = b.get(id)
    if (
      !q ||
      q.nick !== p.nick ||
      q.host !== p.host ||
      q.ip !== p.ip ||
      q.port !== p.port ||
      q.party !== p.party ||
      q.muted !== p.muted
    )
      return false
  }
  return true
}

export function byNick(a: { nick: string; id: string }, b: { nick: string; id: string }): number {
  return a.nick.localeCompare(b.nick, 'ru') || a.id.localeCompare(b.id)
}
