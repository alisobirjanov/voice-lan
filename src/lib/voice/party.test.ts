import { describe, expect, it } from 'vitest'
import {
  accept,
  acceptsRtc,
  createParty,
  decline,
  initialPartyState,
  invite,
  leave,
  type PartyState,
  receiveCancel,
  receiveInvite,
  receiveReply,
  tick
} from './party'
import { partyPeers, type PeerTable, prunePeers, upsertPeer } from './peers'
import type { Announce } from './protocol'

const T0 = 1_000_000

function peer(id: string, party: string | null = null, nick = id.toUpperCase()): Announce {
  return { v: 1, app: 'lan-voice', id, nick, host: `PC-${id}`, port: 5000, party, muted: false }
}

function table(...peers: Announce[]): PeerTable {
  return peers.reduce<PeerTable>((t, p) => upsertPeer(t, p, '192.168.1.10', T0), new Map())
}

describe('peers', () => {
  it('forgets a peer silent for more than 4 s, keeps the same table otherwise', () => {
    const t = table(peer('b'))
    expect(prunePeers(t, T0 + 4_000)).toBe(t)
    expect(prunePeers(t, T0 + 4_001).size).toBe(0)
  })

  it('party members = peers announcing the same party, sorted by nick', () => {
    const t = table(peer('c', 'p1', 'Zed'), peer('b', 'p1', 'Ann'), peer('d', 'p2'), peer('e'))
    expect(partyPeers(t, 'p1').map((p) => p.id)).toEqual(['b', 'c'])
    expect(partyPeers(t, null)).toEqual([])
  })
})

describe('invite', () => {
  it('auto-creates a party and sends the invite', () => {
    const step = invite(initialPartyState, table(peer('b')), 'b', T0, 'p-new')
    expect(step.state.party).toBe('p-new')
    expect(step.state.outgoing.get('b')).toEqual({ party: 'p-new', expiresAt: T0 + 30_000 })
    expect(step.send).toEqual([{ to: 'b', body: { t: 'invite', party: 'p-new' } }])
  })

  it('refuses a peer already in a party or offline', () => {
    const s: PartyState = { ...initialPartyState, party: 'p1' }
    expect(invite(s, table(peer('b', 'p2')), 'b', T0, 'x').error).toBe('TARGET_UNAVAILABLE')
    expect(invite(s, table(), 'b', T0, 'x').error).toBe('TARGET_UNAVAILABLE')
  })

  it('refuses when the party already has 6 members (me + 5)', () => {
    const s: PartyState = { ...initialPartyState, party: 'p1' }
    const t = table(...['b', 'c', 'd', 'e', 'f'].map((id) => peer(id, 'p1')), peer('g'))
    expect(invite(s, t, 'g', T0, 'x').error).toBe('PARTY_FULL')
  })

  it('does not resend while an invite is pending', () => {
    const s1 = invite(initialPartyState, table(peer('b')), 'b', T0, 'p1').state
    expect(invite(s1, table(peer('b')), 'b', T0 + 1, 'x').send).toEqual([])
  })
})

describe('receiving an invite', () => {
  const from = { id: 'a', nick: 'Ali', host: 'PC-a' }

  it('shows it for 30 s', () => {
    const s = receiveInvite(initialPartyState, from, 'p1', T0).state
    expect(s.incoming).toEqual({
      party: 'p1',
      fromId: 'a',
      fromNick: 'Ali',
      fromHost: 'PC-a',
      expiresAt: T0 + 30_000
    })
    expect(tick(s, table(), T0 + 30_000).state.incoming).toBeNull()
  })

  it('answers busy when already in a party or another invite is on screen', () => {
    const inParty = receiveInvite({ ...initialPartyState, party: 'p9' }, from, 'p1', T0)
    expect(inParty.send).toEqual([{ to: 'a', body: { t: 'invite-reply', party: 'p1', status: 'busy' } }])
    const shown = receiveInvite(initialPartyState, from, 'p1', T0).state
    const second = receiveInvite(shown, { ...from, id: 'z' }, 'p2', T0 + 1)
    expect(second.send[0].body).toMatchObject({ t: 'invite-reply', status: 'busy' })
    expect(second.state.incoming?.party).toBe('p1')
  })

  it('cancel from the inviter removes the toast; from someone else does not', () => {
    const s = receiveInvite(initialPartyState, from, 'p1', T0).state
    expect(receiveCancel(s, 'z', 'p1').state.incoming).not.toBeNull()
    expect(receiveCancel(s, 'a', 'p1').state.incoming).toBeNull()
  })
})

describe('accept / decline', () => {
  const from = { id: 'a', nick: 'Ali', host: 'PC-a' }
  const invited = receiveInvite(initialPartyState, from, 'p1', T0).state

  it('joins when the party is alive and not full', () => {
    const step = accept(invited, table(peer('a', 'p1')), T0 + 1000)
    expect(step.error).toBeUndefined()
    expect(step.state.party).toBe('p1')
    expect(step.state.incoming).toBeNull()
  })

  it('expired after 30 s or when nobody announces the party any more', () => {
    expect(accept(invited, table(peer('a', 'p1')), T0 + 30_000).error).toBe('INVITE_EXPIRED')
    expect(accept(invited, table(peer('a')), T0 + 1000).error).toBe('INVITE_EXPIRED')
  })

  it('full party is refused', () => {
    const t = table(...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => peer(id, 'p1')))
    expect(accept(invited, t, T0 + 1000).error).toBe('PARTY_FULL')
  })

  it('decline tells the inviter', () => {
    const step = decline(invited)
    expect(step.state.incoming).toBeNull()
    expect(step.send).toEqual([{ to: 'a', body: { t: 'invite-reply', party: 'p1', status: 'declined' } }])
  })

  it('creating own party declines the pending invite', () => {
    const step = createParty(invited, 'p-own')
    expect(step.state.party).toBe('p-own')
    expect(step.send[0].body).toMatchObject({ t: 'invite-reply', status: 'declined' })
  })
})

describe('outgoing invites', () => {
  const sent = invite(initialPartyState, table(peer('b'), peer('c')), 'b', T0, 'p1').state

  it('decline / busy reply clears the pending row and reports it', () => {
    const step = receiveReply(sent, 'b', 'p1', 'declined')
    expect(step.state.outgoing.size).toBe(0)
    expect(step.feedback).toEqual([{ peerId: 'b', kind: 'declined' }])
    // Ответ на чужое пати игнорируется.
    expect(receiveReply(sent, 'b', 'p-other', 'busy').state.outgoing.size).toBe(1)
  })

  it('joined peer is removed silently; silent one expires after 30 s', () => {
    expect(tick(sent, table(peer('b', 'p1')), T0 + 1000)).toEqual({
      state: { ...sent, outgoing: new Map() },
      send: []
    })
    expect(tick(sent, table(peer('b')), T0 + 29_000).state.outgoing.size).toBe(1)
    expect(tick(sent, table(peer('b')), T0 + 30_000).feedback).toEqual([{ peerId: 'b', kind: 'expired' }])
  })

  it('peer that left the network expires at once', () => {
    expect(tick(sent, table(), T0 + 1000).feedback).toEqual([{ peerId: 'b', kind: 'expired' }])
  })

  it('leaving cancels pending invites', () => {
    const step = leave(sent)
    expect(step.state.party).toBeNull()
    expect(step.state.outgoing.size).toBe(0)
    expect(step.send).toEqual([{ to: 'b', body: { t: 'invite-cancel', party: 'p1' } }])
  })
})

describe('acceptsRtc', () => {
  it('only for my current party', () => {
    expect(acceptsRtc(initialPartyState, 'p1')).toBe(false)
    expect(acceptsRtc({ ...initialPartyState, party: 'p1' }, 'p1')).toBe(true)
    expect(acceptsRtc({ ...initialPartyState, party: 'p1' }, 'p2')).toBe(false)
  })
})
