import { createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../i18n'
import type { NetPort } from '../lib/net'
import type { DevicesPort, RawDevice } from '../lib/voice/devices'
import type { MeshHooks, MeshSignalIn } from '../lib/voice/mesh'
import { DEFAULT_MIC_SETTINGS, type MicInput } from '../lib/voice/mic-settings'
import { createVoice, type MeshPort, type Voice } from './voice'

/**
 * Два-три стора на поддельной сети. Пакет «я тут» доставляется всем остальным
 * узлам, прямое сообщение — узлу с нужным ip:port. `pulse()` повторяет
 * последние пакеты всех узлов — как Rust раз в секунду.
 */
class FakeLan {
  nodes = new Map<
    string,
    {
      port: number
      last: string | null
      onAnnounce: (ip: string, d: string) => void
      onMessage: (ip: string, d: string) => void
    }
  >()
  /** Пакеты «я тут» не доходят (ПК выключили из сети). */
  silenced = new Set<string>()

  net(ip: string, port: number): NetPort {
    return {
      info: async () => ({ tcpPort: port, hostname: `PC-${ip}`, username: 'user', error: null }),
      announce: (payload) => {
        const me = this.nodes.get(ip)
        if (me) me.last = payload
        this.deliver(ip, payload)
      },
      send: (toIp, toPort, payload) => {
        const n = this.nodes.get(toIp)
        if (n && n.port === toPort) n.onMessage(ip, payload)
      },
      listen: async (onAnnounce, onMessage) => {
        this.nodes.set(ip, { port, last: null, onAnnounce, onMessage })
      }
    }
  }

  private deliver(from: string, payload: string): void {
    if (this.silenced.has(from)) return
    for (const [ip, n] of this.nodes) if (ip !== from) n.onAnnounce(from, payload)
  }

  pulse(): void {
    for (const [ip, n] of this.nodes) if (n.last) this.deliver(ip, n.last)
  }
}

/** Поддельные микрофоны: список меняется, change() — как событие devicechange. */
class FakeDevices implements DevicesPort {
  raw: RawDevice[] = []
  probes = 0
  private cb: () => void = () => {}
  async list() {
    return this.raw.map((d) => ({ ...d }))
  }
  onChange(cb: () => void) {
    this.cb = cb
  }
  async probe() {
    this.probes++
  }
  change(raw: RawDevice[]) {
    this.raw = raw
    this.cb()
  }
}

const mic = (deviceId: string, label = deviceId): RawDevice => ({ deviceId, kind: 'audioinput', label })

class FakeMesh implements MeshPort {
  inputs: MicInput[] = []
  /** Чем ответит следующий setInput. */
  deviceOk = true
  synced: string[][] = []
  signals: MeshSignalIn[] = []
  muted = false
  destroyed = false
  constructor(
    public hooks: MeshHooks,
    public initial: MicInput
  ) {}
  get initialDevice() {
    return this.initial.deviceId
  }
  /** Какие микрофоны отдавались после старта. */
  get devices() {
    return this.inputs.map((i) => i.deviceId)
  }
  setInput(input: MicInput) {
    this.inputs.push(input)
    return Promise.resolve(this.deviceOk)
  }
  syncMembers(ids: string[]) {
    this.synced.push([...ids].sort())
  }
  handleSignal(f: MeshSignalIn) {
    this.signals.push(f)
  }
  setMuted(m: boolean) {
    this.muted = m
  }
  destroy() {
    this.destroyed = true
  }
}

interface Node {
  voice: Voice
  meshes: FakeMesh[]
  devices: FakeDevices
  storage: Map<string, string>
  dispose: () => void
}

let idSeq = 0
async function node(
  lan: FakeLan,
  ip: string,
  nick: string,
  opts: { mics?: RawDevice[]; savedMic?: string; savedSettings?: string } = {}
): Promise<Node> {
  const meshes: FakeMesh[] = []
  const devices = new FakeDevices()
  devices.raw = opts.mics ?? []
  const store = new Map<string, string>([['lan-voice.nick', nick]])
  if (opts.savedMic) store.set('lan-voice.mic', opts.savedMic)
  if (opts.savedSettings) store.set('lan-voice.mic-settings', opts.savedSettings)
  let dispose = () => {}
  const voice = createRoot((d) => {
    dispose = d
    return createVoice({
      net: lan.net(ip, 40000 + Number(ip.split('.').pop())),
      devices,
      createMesh: (_id, hooks, input) => {
        const m = new FakeMesh(hooks, input)
        meshes.push(m)
        return m
      },
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
      // Узел .1 получает меньшие id — чтобы порядок был предсказуем.
      newId: () => `${ip}-${String(++idSeq).padStart(4, '0')}`
    })
  })
  await voice.start()
  return { voice, meshes, devices, storage: store, dispose }
}

const mesh = (n: Node) => n.meshes[n.meshes.length - 1]

describe('voice store over a fake LAN', () => {
  let lan: FakeLan
  let a: Node
  let b: Node

  beforeEach(async () => {
    vi.useFakeTimers()
    lan = new FakeLan()
    a = await node(lan, '10.0.0.1', 'Ali')
    b = await node(lan, '10.0.0.2', 'Bek')
    lan.pulse()
  })

  afterEach(() => {
    a.voice.stop()
    b.voice.stop()
    a.dispose()
    b.dispose()
    vi.useRealTimers()
  })

  it('each sees the other in the list', () => {
    expect(a.voice.rows()).toMatchObject([{ nick: 'Bek', host: 'PC-10.0.0.2', status: 'free' }])
    expect(b.voice.rows()).toMatchObject([{ nick: 'Ali', status: 'free' }])
  })

  it('invite → accept → both in one party, mesh peers set up', () => {
    a.voice.invite(b.voice.selfId)
    expect(a.voice.inParty()).toBe(true)
    expect(a.voice.rows()[0].status).toBe('pending')
    expect(b.voice.incoming()).toMatchObject({ fromNick: 'Ali', fromHost: 'PC-10.0.0.1' })

    b.voice.accept()
    expect(b.voice.incoming()).toBeNull()
    expect(a.voice.members().map((m) => m.nick)).toEqual(['Ali', 'Bek'])
    expect(b.voice.members().map((m) => m.nick)).toEqual(['Bek', 'Ali'])
    expect(a.voice.rows()[0].status).toBe('member')
    expect(mesh(a).synced.at(-1)).toEqual([b.voice.selfId])
    expect(mesh(b).synced.at(-1)).toEqual([a.voice.selfId])
  })

  it('WebRTC signals go straight to the other member', () => {
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    const sdp = { type: 'offer' as const, sdp: 'v=0' }
    mesh(a).hooks.sendSignal({ t: 'rtc-offer', to: b.voice.selfId, sdp })
    mesh(b).hooks.sendSignal({ t: 'rtc-ice', to: a.voice.selfId, candidate: null })
    expect(mesh(b).signals).toEqual([{ t: 'rtc-offer', from: a.voice.selfId, sdp }])
    expect(mesh(a).signals).toEqual([{ t: 'rtc-ice', from: b.voice.selfId, candidate: null }])
  })

  it('signals for a party I am not in are dropped', async () => {
    const c = await node(lan, '10.0.0.3', 'Cem')
    lan.pulse()
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    c.voice.createParty()
    // C подделывает offer в чужое пати и в своё — B в другом пати, оба мимо.
    const raw = (party: string) =>
      JSON.stringify({ v: 1, from: c.voice.selfId, t: 'rtc-offer', party, sdp: { type: 'offer', sdp: 'x' } })
    lan.nodes.get('10.0.0.2')!.onMessage('10.0.0.3', raw('not-my-party'))
    expect(mesh(b).signals).toEqual([])
    c.voice.stop()
    c.dispose()
  })

  it('mute is visible to the other member', () => {
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    b.voice.toggleMute()
    expect(mesh(b).muted).toBe(true)
    expect(a.voice.members().find((m) => m.nick === 'Bek')?.muted).toBe(true)
  })

  it('leave → the other one is alone, mic released on the leaver', () => {
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    b.voice.leave()
    expect(mesh(b).destroyed).toBe(true)
    expect(a.voice.members().map((m) => m.nick)).toEqual(['Ali'])
    expect(mesh(a).synced.at(-1)).toEqual([])
    expect(a.voice.rows()[0].status).toBe('free')
  })

  it('decline shows a notice to the inviter', () => {
    a.voice.invite(b.voice.selfId)
    b.voice.decline()
    expect(a.voice.notice()).toBe('Bek: приглашение отклонено')
    expect(a.voice.rows()[0].status).toBe('free')
  })

  it('a notice already on screen follows the language switch', () => {
    a.voice.invite(b.voice.selfId)
    b.voice.decline()
    setLang('uz')
    expect(a.voice.notice()).toBe('Bek: taklif rad etildi')
    setLang('en')
    expect(a.voice.notice()).toBe('Bek declined the invitation')
    setLang('ru')
  })

  it('a peer that goes silent disappears within 5 s and drops out of the party', () => {
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    lan.silenced.add('10.0.0.2')
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(1000)
      lan.pulse()
    }
    expect(a.voice.rows()).toHaveLength(1)
    vi.advanceTimersByTime(1000)
    lan.pulse()
    expect(a.voice.rows()).toHaveLength(0)
    expect(a.voice.members().map((m) => m.nick)).toEqual(['Ali'])
    expect(mesh(a).synced.at(-1)).toEqual([])
  })

  it('unanswered invite expires after 30 s', () => {
    a.voice.invite(b.voice.selfId)
    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(1000)
      lan.pulse()
    }
    expect(b.voice.incoming()).toBeNull()
    expect(a.voice.rows()[0].status).toBe('free')
    expect(a.voice.notice()).toBe('Bek не ответил на приглашение')
  })

  it('second inviter gets "busy" while the first invite is on screen', async () => {
    const c = await node(lan, '10.0.0.3', 'Cem')
    lan.pulse()
    a.voice.invite(b.voice.selfId)
    c.voice.invite(b.voice.selfId)
    expect(b.voice.incoming()?.fromNick).toBe('Ali')
    expect(c.voice.notice()).toBe('Bek сейчас занят')
    c.voice.stop()
    c.dispose()
  })

  it('nick change is announced', () => {
    expect(a.voice.setNick('   ')).toBe(false)
    expect(a.voice.setNick('  Ali  Khan ')).toBe(true)
    expect(b.voice.rows()[0].nick).toBe('Ali Khan')
  })
})

describe('microphone choice', () => {
  let lan: FakeLan
  let nodes: Node[] = []
  const flush = () => new Promise((r) => setTimeout(r, 0))

  beforeEach(() => {
    lan = new FakeLan()
    nodes = []
  })
  afterEach(() => {
    for (const n of nodes) {
      n.voice.stop()
      n.dispose()
    }
  })

  /** A в пати с B; у A — заданные микрофоны. */
  async function pair(opts: { mics?: RawDevice[]; savedMic?: string; savedSettings?: string }) {
    const a = await node(lan, '10.0.1.1', 'Ali', opts)
    const b = await node(lan, '10.0.1.2', 'Bek')
    nodes.push(a, b)
    lan.pulse()
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    return a
  }

  it('lists connected microphones, default first is null', async () => {
    const a = await pair({ mics: [mic('default', 'По умолчанию'), mic('h1', 'Гарнитура')] })
    expect(a.voice.mics()).toEqual([{ id: 'h1', label: 'Гарнитура' }])
    expect(a.voice.currentMic()).toBeNull()
    expect(mesh(a).initialDevice).toBeNull()
  })

  it('switching during a party goes to the mesh and is remembered', async () => {
    const a = await pair({ mics: [mic('h1'), mic('h2')] })
    a.voice.selectMic('h2')
    expect(mesh(a).devices).toEqual(['h2'])
    expect(a.storage.get('lan-voice.mic')).toBe('h2')
    a.voice.selectMic(null)
    expect(mesh(a).devices).toEqual(['h2', null])
    expect(a.storage.get('lan-voice.mic')).toBe('')
  })

  it('saved microphone is used from the start of the next party', async () => {
    const a = await pair({ mics: [mic('h1'), mic('h2')], savedMic: 'h2' })
    expect(mesh(a).initialDevice).toBe('h2')
    expect(a.voice.currentMic()).toBe('h2')
  })

  it('unplugged → default + hint; plugged back → selected again', async () => {
    const a = await pair({ mics: [mic('h1'), mic('h2')], savedMic: 'h2' })
    a.devices.change([mic('h1')])
    await flush()
    expect(a.voice.currentMic()).toBeNull()
    expect(a.voice.micMissing()).toBe(true)
    expect(mesh(a).devices).toEqual([null])
    a.devices.change([mic('h1'), mic('h2')])
    await flush()
    expect(a.voice.micMissing()).toBe(false)
    expect(mesh(a).devices).toEqual([null, 'h2'])
  })

  it('failed switch keeps the old one and says so', async () => {
    const a = await pair({ mics: [mic('h1'), mic('h2')] })
    mesh(a).deviceOk = false
    a.voice.selectMic('h1')
    await flush()
    expect(a.voice.notice()).toBe('Не удалось включить этот микрофон')
    // Повторный выбор того же снова пробует (стор не считает его включённым).
    mesh(a).deviceOk = true
    a.voice.selectMic(null)
    a.voice.selectMic('h1')
    expect(mesh(a).devices).toEqual(['h1', 'h1'])
  })

  it('no names yet → opening the list probes the mic once and re-reads', async () => {
    const a = await pair({ mics: [mic('', '')] })
    expect(a.voice.mics()).toEqual([])
    a.devices.raw = [mic('h1', 'Гарнитура')]
    await a.voice.loadMicNames()
    expect(a.devices.probes).toBe(1)
    expect(a.voice.mics()).toEqual([{ id: 'h1', label: 'Гарнитура' }])
    await a.voice.loadMicNames()
    expect(a.devices.probes).toBe(1)
  })
})

describe('microphone settings', () => {
  let lan: FakeLan
  let nodes: Node[] = []

  beforeEach(() => {
    lan = new FakeLan()
    nodes = []
  })
  afterEach(() => {
    for (const n of nodes) {
      n.voice.stop()
      n.dispose()
    }
  })

  it('nothing changed → the party opens the mic exactly as before', async () => {
    const a = await node(lan, '10.0.2.1', 'Ali')
    const b = await node(lan, '10.0.2.2', 'Bek')
    nodes.push(a, b)
    lan.pulse()
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    expect(mesh(a).initial).toEqual({ deviceId: null, ...DEFAULT_MIC_SETTINGS })
  })

  it('changed outside a party → remembered, and the next party starts with it', async () => {
    const a = await node(lan, '10.0.2.1', 'Ali')
    const b = await node(lan, '10.0.2.2', 'Bek')
    nodes.push(a, b)
    lan.pulse()
    a.voice.setMicSettings({ suppression: 'standard', gateDb: -60 })
    expect(a.meshes).toHaveLength(0)
    expect(JSON.parse(a.storage.get('lan-voice.mic-settings')!)).toMatchObject({
      suppression: 'standard',
      gateDb: -60,
      echoCancellation: true
    })
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    expect(mesh(a).initial).toMatchObject({ suppression: 'standard', gateDb: -60 })
  })

  it('saved settings are read on start', async () => {
    const a = await node(lan, '10.0.2.1', 'Ali', {
      savedSettings: JSON.stringify({ suppression: 'off', echoCancellation: false })
    })
    nodes.push(a)
    expect(a.voice.micSettings()).toEqual({ ...DEFAULT_MIC_SETTINGS, suppression: 'off', echoCancellation: false })
  })

  it('changed during a party → goes to the mesh together with the current mic', async () => {
    const a = await node(lan, '10.0.2.1', 'Ali', { mics: [mic('h1'), mic('h2')], savedMic: 'h2' })
    const b = await node(lan, '10.0.2.2', 'Bek')
    nodes.push(a, b)
    lan.pulse()
    a.voice.invite(b.voice.selfId)
    b.voice.accept()
    a.voice.setMicSettings({ gate: false })
    expect(mesh(a).inputs).toEqual([{ ...DEFAULT_MIC_SETTINGS, deviceId: 'h2', gate: false }])
    // То же значение ещё раз — mesh не трогаем (не переоткрываем микрофон зря).
    a.voice.setMicSettings({ gate: false })
    expect(mesh(a).inputs).toHaveLength(1)
  })
})
