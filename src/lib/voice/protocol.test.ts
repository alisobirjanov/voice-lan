import { describe, expect, it } from 'vitest'
import { cleanNick, parseAnnounce, parseMessage } from './protocol'

const announce = {
  v: 1,
  app: 'lan-voice',
  id: 'a1',
  nick: 'Ali',
  host: 'PC-07',
  port: 50123,
  party: null,
  muted: false
}

describe('parseAnnounce', () => {
  it('accepts a valid packet', () => {
    expect(parseAnnounce(JSON.stringify(announce))).toEqual(announce)
    expect(parseAnnounce(JSON.stringify({ ...announce, party: 'p1' }))?.party).toBe('p1')
  })

  it.each([
    ['not json', 'hello'],
    ['array', '[1]'],
    ['other app', JSON.stringify({ ...announce, app: 'other' })],
    ['other version', JSON.stringify({ ...announce, v: 2 })],
    ['empty nick', JSON.stringify({ ...announce, nick: '' })],
    ['long nick', JSON.stringify({ ...announce, nick: 'x'.repeat(25) })],
    ['port 0', JSON.stringify({ ...announce, port: 0 })],
    ['port string', JSON.stringify({ ...announce, port: '5000' })],
    ['party number', JSON.stringify({ ...announce, party: 5 })],
    ['muted missing', JSON.stringify({ ...announce, muted: undefined })]
  ])('rejects %s', (_name, text) => {
    expect(parseAnnounce(text)).toBeNull()
  })

  it('drops unknown fields', () => {
    expect(parseAnnounce(JSON.stringify({ ...announce, extra: 1 }))).toEqual(announce)
  })
})

describe('parseMessage', () => {
  const base = { v: 1, from: 'a1', party: 'p1' }

  it('parses invite / reply / cancel', () => {
    expect(parseMessage(JSON.stringify({ ...base, t: 'invite' }))).toEqual({ ...base, t: 'invite' })
    expect(parseMessage(JSON.stringify({ ...base, t: 'invite-reply', status: 'busy' }))).toEqual({
      ...base,
      t: 'invite-reply',
      status: 'busy'
    })
    expect(parseMessage(JSON.stringify({ ...base, t: 'invite-reply', status: 'maybe' }))).toBeNull()
    expect(parseMessage(JSON.stringify({ ...base, t: 'invite-cancel' }))?.t).toBe('invite-cancel')
  })

  it('parses rtc frames and checks sdp type', () => {
    const offer = { ...base, t: 'rtc-offer', sdp: { type: 'offer', sdp: 'v=0' } }
    expect(parseMessage(JSON.stringify(offer))).toEqual(offer)
    expect(parseMessage(JSON.stringify({ ...offer, sdp: { type: 'answer', sdp: 'v=0' } }))).toBeNull()
    const ice = { ...base, t: 'rtc-ice', candidate: { candidate: 'c', sdpMid: '0', sdpMLineIndex: 0 } }
    expect(parseMessage(JSON.stringify(ice))).toEqual(ice)
    expect(parseMessage(JSON.stringify({ ...base, t: 'rtc-ice', candidate: null }))).toEqual({
      ...base,
      t: 'rtc-ice',
      candidate: null
    })
    expect(parseMessage(JSON.stringify({ ...base, t: 'rtc-ice', candidate: 5 }))).toBeNull()
  })

  it('rejects missing party, unknown type, wrong version', () => {
    expect(parseMessage(JSON.stringify({ v: 1, from: 'a1', t: 'invite' }))).toBeNull()
    expect(parseMessage(JSON.stringify({ ...base, t: 'hack' }))).toBeNull()
    expect(parseMessage(JSON.stringify({ ...base, v: 2, t: 'invite' }))).toBeNull()
  })
})

describe('cleanNick', () => {
  it('trims, collapses spaces and limits length', () => {
    expect(cleanNick('  Ali   Vali ')).toBe('Ali Vali')
    expect(cleanNick('x'.repeat(40))).toHaveLength(24)
    expect(cleanNick('   ')).toBeNull()
  })
})
