import { createMemo, createSignal } from 'solid-js'
import { type Key, type Params, t } from '../i18n'
import type { NetInfo, NetPort } from '../lib/net'
import type { MicStatus } from '../lib/voice/audio-pipeline'
import {
  type DevicesPort,
  effectiveMic,
  micOptions,
  needsLabels,
  type RawDevice
} from '../lib/voice/devices'
import type { MeshHooks, MeshSignalIn, MeshSignalOut } from '../lib/voice/mesh'
import {
  inputKey,
  type MicInput,
  type MicSettings,
  parseMicSettings
} from '../lib/voice/mic-settings'
import * as P from '../lib/voice/party'
import {
  byNick,
  partyCount,
  partyPeers,
  type PeerTable,
  prunePeers,
  sameVisible,
  upsertPeer
} from '../lib/voice/peers'
import {
  type Announce,
  APP_TAG,
  cleanNick,
  type Message,
  type MessageBody,
  PARTY_MAX,
  parseAnnounce,
  parseMessage
} from '../lib/voice/protocol'

/**
 * Стор голосового чата: связывает сеть (NetPort), правила пати (lib/voice/party)
 * и звук (VoiceMesh). Вместо сервера киоска — пакеты «я тут» и прямые
 * сообщения. Фабрика, а не модуль-синглтон: тесты поднимают два стора на
 * поддельной сети (voice.test.ts).
 */

export interface MeshPort {
  syncMembers(remoteIds: string[]): void
  handleSignal(frame: MeshSignalIn): void
  setMuted(muted: boolean): void
  /** false — микрофон с этими настройками не открылся, работает прежний. */
  setInput(input: MicInput): Promise<boolean>
  destroy(): void
}

export interface VoiceDeps {
  net: NetPort
  devices: DevicesPort
  createMesh(selfId: string, hooks: MeshHooks, input: MicInput): MeshPort
  storage: Pick<Storage, 'getItem' | 'setItem'>
  newId(): string
}

const NICK_KEY = 'lan-voice.nick'
/** id выбранного микрофона; пусто — по умолчанию Windows. */
const MIC_KEY = 'lan-voice.mic'
/** Шумоподавление, порог и т. д. — JSON MicSettings. */
const MIC_SETTINGS_KEY = 'lan-voice.mic-settings'
const TICK_MS = 1000
const NOTICE_MS = 5000

const ERROR_KEY: Record<P.PartyError, Key> = {
  ALREADY_IN_PARTY: 'error.alreadyInParty',
  PARTY_FULL: 'error.partyFull',
  TARGET_UNAVAILABLE: 'error.targetUnavailable',
  INVITE_EXPIRED: 'error.inviteExpired'
}

const MIC_STATUS_KEY: Partial<Record<MicStatus, Key>> = {
  denied: 'micStatus.denied',
  'no-device': 'micStatus.noDevice',
  error: 'micStatus.error'
}

const FEEDBACK_KEY: Record<P.Feedback['kind'], Key> = {
  declined: 'feedback.declined',
  busy: 'feedback.busy',
  expired: 'feedback.expired'
}

/** Сообщение хранится ключом и переводится при показе — следует за сменой языка. */
interface Notice {
  key: Key
  params?: Params
}

export interface MemberView {
  id: string
  nick: string
  host: string
  isSelf: boolean
  muted: boolean
  talking: boolean
}

/** member — в моём пати; pending — позван, ждём ответа; busy — в другом пати. */
export type PeerStatus = 'member' | 'pending' | 'busy' | 'free'

export interface PeerRow {
  id: string
  nick: string
  host: string
  status: PeerStatus
  /** Сколько человек в пати этого ПК (0 — не в пати). */
  partySize: number
}

export type Voice = ReturnType<typeof createVoice>

export function createVoice(deps: VoiceDeps) {
  const selfId = deps.newId()
  const [info, setInfo] = createSignal<NetInfo | null>(null)
  const [nick, setNick] = createSignal<string | null>(deps.storage.getItem(NICK_KEY))
  // Для экрана: меняется, только когда меняется видимое (не на каждый пакет).
  const [peers, setPeers] = createSignal<PeerTable>(new Map())
  const [partyState, setPartyState] = createSignal<P.PartyState>(P.initialPartyState)
  const [muted, setMuted] = createSignal(false)
  const [micStatus, setMicStatus] = createSignal<MicStatus>('idle')
  const [micEnhanced, setMicEnhanced] = createSignal(false)
  const [talking, setTalking] = createSignal<Record<string, boolean>>({})
  const [selfTalking, setSelfTalking] = createSignal(false)
  const [notice, setNotice] = createSignal<Notice | null>(null)
  const [rawDevices, setRawDevices] = createSignal<RawDevice[] | null>(null)
  const [savedMic, setSavedMic] = createSignal<string | null>(deps.storage.getItem(MIC_KEY) || null)
  const mics = createMemo(() => micOptions(rawDevices() ?? []))
  // Правило одно: выбранный, если подключён, иначе по умолчанию.
  const currentMic = createMemo(() => effectiveMic(savedMic(), mics()))
  const [micSettings, writeMicSettings] = createSignal<MicSettings>(
    parseMicSettings(deps.storage.getItem(MIC_SETTINGS_KEY))
  )
  /** Что открывать: меняется, только когда меняется микрофон или настройка. */
  const micInput = createMemo(
    (): MicInput => ({ deviceId: currentMic(), ...micSettings() }),
    undefined,
    { equals: (a, b) => inputKey(a) === inputKey(b) }
  )

  // Полная таблица с временем последнего пакета — для логики.
  let table: PeerTable = new Map()
  let mesh: MeshPort | null = null
  let meshKey = ''
  /** inputKey микрофона, уже отданного mesh. */
  let meshInput = ''
  let tickTimer: ReturnType<typeof setInterval> | null = null
  let noticeTimer: ReturnType<typeof setTimeout> | null = null

  function flash(key: Key, params?: Params): void {
    setNotice({ key, params })
    if (noticeTimer) clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => setNotice(null), NOTICE_MS)
  }

  function setTable(next: PeerTable): void {
    table = next
    if (!sameVisible(next, peers())) setPeers(next)
  }

  function announce(): void {
    const i = info()
    const n = nick()
    if (!i || i.error || !n) return
    const a: Announce = {
      v: 1,
      app: APP_TAG,
      id: selfId,
      nick: n,
      host: i.hostname,
      port: i.tcpPort,
      party: partyState().party,
      muted: muted()
    }
    deps.net.announce(JSON.stringify(a))
  }

  function sendTo(peerId: string, body: MessageBody): void {
    const p = table.get(peerId)
    if (!p) return
    deps.net.send(p.ip, p.port, JSON.stringify({ v: 1, from: selfId, ...body }))
  }

  const meshHooks: MeshHooks = {
    sendSignal(frame: MeshSignalOut) {
      const party = partyState().party
      if (!party) return
      const { to, ...rest } = frame
      sendTo(to, { ...rest, party } as MessageBody)
    },
    onTalking: (id, isTalking) => setTalking((t) => ({ ...t, [id]: isTalking })),
    onSelfTalking: setSelfTalking,
    onMicStatus: (status, enhanced) => {
      setMicStatus(status)
      setMicEnhanced(enhanced)
      // Микрофон открылся — браузер теперь отдаёт имена устройств.
      if (status === 'ok' && needsLabels(rawDevices() ?? [])) void refreshDevices()
    }
  }

  async function refreshDevices(): Promise<void> {
    setRawDevices(await deps.devices.list())
    applyMic()
  }

  /** Отдать mesh текущий микрофон с настройками, если что-то сменилось. */
  function applyMic(): void {
    const want = micInput()
    const key = inputKey(want)
    if (!mesh || key === meshInput) return
    const prev = meshInput
    meshInput = key
    const target = mesh
    void target.setInput(want).then((ok) => {
      if (ok || mesh !== target) return
      meshInput = prev
      flash('micStatus.switchFailed')
    })
  }

  /** Привести звуковые соединения к текущему составу пати. */
  function reconcileMesh(): void {
    const party = partyState().party
    if (!party) {
      if (!mesh) return
      mesh.destroy()
      mesh = null
      meshKey = ''
      setTalking({})
      setSelfTalking(false)
      setMicStatus('idle')
      setMicEnhanced(false)
      return
    }
    const ids = partyPeers(table, party).map((p) => p.id)
    const key = `${party}|${[...ids].sort().join(',')}`
    if (mesh && key === meshKey) return
    meshKey = key
    if (!mesh) {
      meshInput = inputKey(micInput())
      mesh = deps.createMesh(selfId, meshHooks, micInput())
      mesh.setMuted(muted())
    }
    setTalking((t) => Object.fromEntries(Object.entries(t).filter(([id]) => ids.includes(id))))
    mesh.syncMembers(ids)
  }

  function apply(step: P.Step): void {
    const prevParty = partyState().party
    setPartyState(step.state)
    for (const o of step.send) sendTo(o.to, o.body)
    if (step.error) flash(ERROR_KEY[step.error], { max: PARTY_MAX })
    for (const f of step.feedback ?? []) {
      // Ник берём сейчас: позже ПК может пропасть из таблицы.
      const who = table.get(f.peerId)?.nick ?? t('feedback.someone')
      flash(FEEDBACK_KEY[f.kind], { who })
    }
    if (prevParty !== step.state.party) announce()
    reconcileMesh()
  }

  function onAnnounce(ip: string, data: string): void {
    const a = parseAnnounce(data)
    if (!a || a.id === selfId) return
    setTable(upsertPeer(table, a, ip, Date.now()))
    // Позванный мог войти и тут же выйти между тиками — снимаем «отправлено»
    // по самому пакету, иначе строка зависнет и через 30 с соврёт «не ответил».
    // apply() заодно приводит звук к новому составу пати.
    apply(P.tick(partyState(), table, Date.now()))
  }

  function toMeshSignal(m: Message): MeshSignalIn | null {
    if (m.t === 'rtc-offer' || m.t === 'rtc-answer') return { t: m.t, from: m.from, sdp: m.sdp }
    if (m.t === 'rtc-ice') return { t: m.t, from: m.from, candidate: m.candidate }
    return null
  }

  function onMessage(_ip: string, data: string): void {
    const m = parseMessage(data)
    if (!m || m.from === selfId) return
    switch (m.t) {
      case 'invite': {
        const from = table.get(m.from)
        if (from) apply(P.receiveInvite(partyState(), from, m.party, Date.now()))
        return
      }
      case 'invite-reply':
        apply(P.receiveReply(partyState(), m.from, m.party, m.status))
        return
      case 'invite-cancel':
        apply(P.receiveCancel(partyState(), m.from, m.party))
        return
      default: {
        const signal = toMeshSignal(m)
        if (signal && mesh && P.acceptsRtc(partyState(), m.party)) mesh.handleSignal(signal)
      }
    }
  }

  function tick(): void {
    const now = Date.now()
    const pruned = prunePeers(table, now)
    if (pruned !== table) setTable(pruned)
    apply(P.tick(partyState(), table, now))
  }

  // ── для экрана ───────────────────────────────────────────────────────────

  const members = createMemo((): MemberView[] => {
    const party = partyState().party
    if (!party) return []
    const t = talking()
    return [
      {
        id: selfId,
        nick: nick() ?? '',
        host: info()?.hostname ?? '',
        isSelf: true,
        muted: muted(),
        talking: selfTalking()
      },
      ...partyPeers(peers(), party).map((p) => ({
        id: p.id,
        nick: p.nick,
        host: p.host,
        isSelf: false,
        muted: p.muted,
        talking: t[p.id] ?? false
      }))
    ]
  })

  const rows = createMemo((): PeerRow[] => {
    const t = peers()
    const st = partyState()
    return [...t.values()].sort(byNick).map((p) => ({
      id: p.id,
      nick: p.nick,
      host: p.host,
      status:
        st.party && p.party === st.party
          ? 'member'
          : st.outgoing.has(p.id)
            ? 'pending'
            : p.party
              ? 'busy'
              : 'free',
      partySize: p.party ? partyCount(t, p.party) + (p.party === st.party ? 1 : 0) : 0
    }))
  })

  return {
    selfId,
    info,
    nick,
    rows,
    members,
    inParty: () => partyState().party !== null,
    partyFull: () => members().length >= PARTY_MAX,
    incoming: () => partyState().incoming,
    muted,
    micWarning: (): string | null => {
      const key = MIC_STATUS_KEY[micStatus()]
      return key ? t(key) : null
    },
    micEnhanced,
    /** Всплывающее сообщение на текущем языке. */
    notice: (): string | null => {
      const n = notice()
      return n ? t(n.key, n.params) : null
    },
    /** Подключённые микрофоны для списка. */
    mics,
    /** Какой микрофон сейчас работает: id или null (по умолчанию). */
    currentMic,
    /** Выбранный микрофон отключён — работает микрофон по умолчанию. */
    micMissing: (): boolean =>
      rawDevices() !== null && savedMic() !== null && currentMic() === null,
    micSettings,
    /** Микрофон с настройками — для проверки на экране настроек. */
    micInput,

    async start(): Promise<void> {
      deps.devices.onChange(() => void refreshDevices())
      await refreshDevices()
      await deps.net.listen(onAnnounce, onMessage)
      setInfo(await deps.net.info())
      announce()
      tickTimer = setInterval(tick, TICK_MS)
    },
    /** Выбор в списке. null — по умолчанию Windows. Запоминается. */
    selectMic(deviceId: string | null): void {
      deps.storage.setItem(MIC_KEY, deviceId ?? '')
      setSavedMic(deviceId)
      applyMic()
    },
    /** Поменять настройки микрофона. Запоминается; в пати — применяется сразу. */
    setMicSettings(patch: Partial<MicSettings>): void {
      const next = { ...micSettings(), ...patch }
      deps.storage.setItem(MIC_SETTINGS_KEY, JSON.stringify(next))
      writeMicSettings(next)
      applyMic()
    },
    /** Перед открытием списка: имён нет — один раз коротко открыть микрофон. */
    async loadMicNames(): Promise<void> {
      if (!needsLabels(rawDevices() ?? [])) return
      await deps.devices.probe()
      await refreshDevices()
    },
    stop(): void {
      if (tickTimer) clearInterval(tickTimer)
      if (noticeTimer) clearTimeout(noticeTimer)
      mesh?.destroy()
      mesh = null
    },
    /** false — ник пустой. */
    setNick(raw: string): boolean {
      const n = cleanNick(raw)
      if (!n) return false
      deps.storage.setItem(NICK_KEY, n)
      setNick(n)
      announce()
      return true
    },
    createParty: () => apply(P.createParty(partyState(), deps.newId())),
    invite: (peerId: string) =>
      apply(P.invite(partyState(), table, peerId, Date.now(), deps.newId())),
    accept: () => apply(P.accept(partyState(), table, Date.now())),
    decline: () => apply(P.decline(partyState())),
    leave: () => apply(P.leave(partyState())),
    toggleMute(): void {
      const next = !muted()
      setMuted(next)
      mesh?.setMuted(next)
      announce()
    }
  }
}
