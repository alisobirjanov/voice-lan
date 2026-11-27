import { partyCount, type PeerTable } from './peers'
import { INVITE_TTL_MS, type MessageBody, PARTY_MAX } from './protocol'

/**
 * Правила пати без сервера. Раньше их проверял сервер в одном месте; теперь
 * каждый ПК проверяет у себя, а состав пати — это все, кто объявляет тот же
 * номер пати в пакете «я тут» (см. peers.ts).
 *
 * Каждое действие — чистая функция: новое состояние + какие сообщения
 * отправить + ошибка/отклик для экрана. Сеть и таймеры — в сторе.
 */

export interface IncomingInvite {
  party: string
  fromId: string
  fromNick: string
  fromHost: string
  expiresAt: number
}

export interface OutgoingInvite {
  party: string
  expiresAt: number
}

export interface PartyState {
  /** Мой номер пати или null. */
  party: string | null
  incoming: IncomingInvite | null
  /** Кого я позвал и жду ответа: id ПК → приглашение. */
  outgoing: ReadonlyMap<string, OutgoingInvite>
}

export const initialPartyState: PartyState = {
  party: null,
  incoming: null,
  outgoing: new Map()
}

export type PartyError =
  | 'ALREADY_IN_PARTY'
  | 'PARTY_FULL'
  | 'TARGET_UNAVAILABLE'
  | 'INVITE_EXPIRED'

export interface Feedback {
  peerId: string
  kind: 'declined' | 'busy' | 'expired'
}

export interface Outgoing {
  to: string
  body: MessageBody
}

export interface Step {
  state: PartyState
  send: Outgoing[]
  error?: PartyError
  feedback?: Feedback[]
}

const same = (state: PartyState): Step => ({ state, send: [] })

/** Отказаться от висящего входящего приглашения (вхожу в другое пати). */
function dropIncoming(state: PartyState): Step {
  const inc = state.incoming
  if (!inc) return same(state)
  return {
    state: { ...state, incoming: null },
    send: [{ to: inc.fromId, body: { t: 'invite-reply', party: inc.party, status: 'declined' } }]
  }
}

export function createParty(state: PartyState, newPartyId: string): Step {
  if (state.party) return { ...same(state), error: 'ALREADY_IN_PARTY' }
  const step = dropIncoming(state)
  return { ...step, state: { ...step.state, party: newPartyId } }
}

/** Позвать ПК. Не в пати — пати создаётся автоматически. */
export function invite(
  state: PartyState,
  peers: PeerTable,
  peerId: string,
  now: number,
  newPartyId: string
): Step {
  const target = peers.get(peerId)
  if (!target || target.party !== null) return { ...same(state), error: 'TARGET_UNAVAILABLE' }
  if (state.outgoing.has(peerId)) return same(state)
  const party = state.party ?? newPartyId
  if (1 + partyCount(peers, party) >= PARTY_MAX) return { ...same(state), error: 'PARTY_FULL' }

  const base = state.party ? same(state) : dropIncoming(state)
  const outgoing = new Map(base.state.outgoing)
  outgoing.set(peerId, { party, expiresAt: now + INVITE_TTL_MS })
  return {
    state: { ...base.state, party, outgoing },
    send: [...base.send, { to: peerId, body: { t: 'invite', party } }]
  }
}

export function receiveInvite(
  state: PartyState,
  from: { id: string; nick: string; host: string },
  party: string,
  now: number
): Step {
  if (state.party === party) return same(state)
  const inc = state.incoming
  const busy =
    state.party !== null || (inc !== null && inc.expiresAt > now && inc.party !== party)
  if (busy)
    return { ...same(state), send: [{ to: from.id, body: { t: 'invite-reply', party, status: 'busy' } }] }
  return same({
    ...state,
    incoming: {
      party,
      fromId: from.id,
      fromNick: from.nick,
      fromHost: from.host,
      expiresAt: now + INVITE_TTL_MS
    }
  })
}

export function receiveReply(
  state: PartyState,
  fromId: string,
  party: string,
  status: 'declined' | 'busy'
): Step {
  if (state.outgoing.get(fromId)?.party !== party) return same(state)
  const outgoing = new Map(state.outgoing)
  outgoing.delete(fromId)
  return { ...same({ ...state, outgoing }), feedback: [{ peerId: fromId, kind: status }] }
}

export function receiveCancel(state: PartyState, fromId: string, party: string): Step {
  const inc = state.incoming
  if (!inc || inc.fromId !== fromId || inc.party !== party) return same(state)
  return same({ ...state, incoming: null })
}

export function accept(state: PartyState, peers: PeerTable, now: number): Step {
  const inc = state.incoming
  if (!inc || inc.expiresAt <= now)
    return { ...same({ ...state, incoming: null }), error: 'INVITE_EXPIRED' }
  const cleared = { ...state, incoming: null }
  if (state.party) return { ...same(cleared), error: 'ALREADY_IN_PARTY' }
  const members = partyCount(peers, inc.party)
  // В сети никто не объявляет это пати — все уже вышли.
  if (members === 0) return { ...same(cleared), error: 'INVITE_EXPIRED' }
  if (members >= PARTY_MAX) return { ...same(cleared), error: 'PARTY_FULL' }
  return same({ ...cleared, party: inc.party, outgoing: new Map() })
}

export function decline(state: PartyState): Step {
  return dropIncoming(state)
}

/** Выйти: перестаю объявлять пати; позванным — «приглашение отменено». */
export function leave(state: PartyState): Step {
  const send: Outgoing[] = [...state.outgoing].map(([to, o]) => ({
    to,
    body: { t: 'invite-cancel', party: o.party }
  }))
  return { state: { ...state, party: null, outgoing: new Map() }, send }
}

/** Раз в секунду: истечение приглашений и уборка позванных, которые уже вошли. */
export function tick(state: PartyState, peers: PeerTable, now: number): Step {
  let next = state
  if (state.incoming && state.incoming.expiresAt <= now) next = { ...next, incoming: null }

  const feedback: Feedback[] = []
  let outgoing: Map<string, OutgoingInvite> | null = null
  for (const [id, o] of state.outgoing) {
    const peer = peers.get(id)
    const joined = peer?.party === o.party
    const gone = !peer || o.expiresAt <= now
    if (!joined && !gone) continue
    outgoing ??= new Map(state.outgoing)
    outgoing.delete(id)
    if (!joined) feedback.push({ peerId: id, kind: 'expired' })
  }
  if (outgoing) next = { ...next, outgoing }
  return feedback.length > 0 ? { ...same(next), feedback } : same(next)
}

/** Служебные сообщения WebRTC принимаем только для своего текущего пати. */
export function acceptsRtc(state: PartyState, party: string): boolean {
  return state.party !== null && state.party === party
}
