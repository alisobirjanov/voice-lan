import {
  analyserLevel,
  type AudioPipeline,
  createAudioPipeline,
  type MicStatus
} from './audio-pipeline'
import { inputKey, type MicInput } from './mic-settings'

/**
 * Перенесено из киоска (tauri-app/src/lib/voice/mesh.ts) без изменения
 * поведения; номер ПК заменён строковым id приложения. Добавлено: смена
 * микрофона и его настроек на ходу (setInput).
 *
 * LAN WebRTC audio mesh: one RTCPeerConnection per REMOTE party member, audio
 * only, host ICE candidates only (same L2 network — no STUN/TURN), perfect
 * negotiation per peer (politeness derived from peerId order, so glare resolves
 * deterministically without extra coordination). Signaling frames go out
 * through the injected `sendSignal` (direct TCP messages via the store) and
 * come back in via `handleSignal`.
 *
 * Ordering rules this class enforces (found the hard way in review):
 *  - Peer creation is SYNCHRONOUS on snapshot reconcile. The mic pipeline is
 *    acquired in the background and its track is attached to every peer when
 *    ready (addTrack → renegotiation). A peer therefore always EXISTS to
 *    receive a relayed offer — waiting for getUserMedia before creating peers
 *    deadlocked the impolite side of a pair.
 *  - Signals for a peerId with no peer yet are QUEUED (bounded) and drained on
 *    creation — the joiner's offer (TCP) can outrun its «я в пати» packet (UDP).
 *  - Per-peer signals are processed on a promise CHAIN — concurrent
 *    setRemoteDescription calls on one connection corrupt negotiation.
 *  - A failed mic acquisition is retried with a cooldown (a game may hold the
 *    device exclusively); success upgrades listen-only → sending live.
 *
 * Framework-free by design: the store owns reactivity, this class owns RTC.
 */

export interface MeshHooks {
  sendSignal(frame: MeshSignalOut): void
  /** Remote "is talking" transitions, polled from receiver audio levels. */
  onTalking(peerId: string, talking: boolean): void
  onSelfTalking(talking: boolean): void
  onMicStatus(status: MicStatus, enhanced: boolean): void
}

/** Speaking threshold on 0..1 audio levels, with a short hangover. */
const TALK_LEVEL = 0.02
const TALK_POLL_MS = 250
const TALK_HANGOVER_TICKS = 2
/** Retry a failed mic acquisition at most this often. */
const MIC_RETRY_MS = 15_000
/** Max queued signal frames per not-yet-created peer. */
const SIGNAL_QUEUE_MAX = 32

export type MeshSignalIn =
  | { t: 'rtc-offer'; from: string; sdp: RTCSessionDescriptionInit }
  | { t: 'rtc-answer'; from: string; sdp: RTCSessionDescriptionInit }
  | { t: 'rtc-ice'; from: string; candidate: RTCIceCandidateInit | null }

export type MeshSignalOut =
  | { t: 'rtc-offer'; to: string; sdp: RTCSessionDescriptionInit }
  | { t: 'rtc-answer'; to: string; sdp: RTCSessionDescriptionInit }
  | { t: 'rtc-ice'; to: string; candidate: RTCIceCandidateInit | null }

interface Peer {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  makingOffer: boolean
  ignoreOffer: boolean
  polite: boolean
  talkingTicks: number
  talking: boolean
  /** Serializes offer/answer/ICE handling for this connection. */
  signalChain: Promise<void>
}

export class VoiceMesh {
  private peers = new Map<string, Peer>()
  private pendingSignals = new Map<string, MeshSignalIn[]>()
  private pipeline: AudioPipeline | null = null
  private pipelinePromise: Promise<AudioPipeline | null> | null = null
  private micFailedAt = 0
  private talkTimer: ReturnType<typeof setInterval> | null = null
  private muted = false
  private destroyed = false
  private selfTicks = 0
  private selfTalking = false
  /** С каким микрофоном и настройками работает текущий pipeline. */
  private pipelineInput: MicInput
  /** Переключения микрофона идут по одному. */
  private switching: Promise<boolean> = Promise.resolve(true)

  constructor(
    private readonly selfId: string,
    private readonly hooks: MeshHooks,
    /** Какой микрофон и с какими настройками открывать. */
    private input: MicInput
  ) {
    this.pipelineInput = input
  }

  /**
   * Acquire the mic once; on failure allow a cooled-down retry (listen-only in
   * the meantime). When it eventually succeeds the track is attached to every
   * live peer (renegotiation upgrades recvonly → sendrecv).
   */
  private ensurePipeline(): Promise<AudioPipeline | null> {
    if (this.pipeline) return Promise.resolve(this.pipeline)
    if (!this.pipelinePromise) {
      if (Date.now() - this.micFailedAt < MIC_RETRY_MS) return Promise.resolve(null)
      const requested = this.input
      this.pipelinePromise = createAudioPipeline(requested)
        .then((p) => {
          if (this.destroyed) {
            p.destroy()
            return null
          }
          // Пока открывался, выбрали другой микрофон — открываем выбранный.
          if (requested !== this.input) {
            p.destroy()
            this.pipelinePromise = null
            return this.ensurePipeline()
          }
          this.pipeline = p
          this.pipelineInput = requested
          p.setMuted(this.muted)
          this.hooks.onMicStatus('ok', p.enhanced)
          this.attachLocalTracks()
          return p
        })
        .catch((err: Error & { micStatus?: MicStatus }) => {
          this.pipelinePromise = null
          // Не открылся уже не выбранный микрофон — сразу пробуем выбранный.
          if (requested !== this.input) return this.ensurePipeline()
          // No mic → stay in the party listen-only; UI explains via micStatus.
          // Reset the promise so a later reconcile can retry (e.g. the game
          // that held the device exclusively has exited).
          this.micFailedAt = Date.now()
          this.hooks.onMicStatus(err.micStatus ?? 'error', false)
          return null
        })
    }
    return this.pipelinePromise
  }

  /**
   * Сменить микрофон или его настройки на ходу. Новый открывается целиком
   * (с шумодавом), его звук подменяет старый во всех соединениях через
   * replaceTrack — без переподключения. false — новый не открылся, работает
   * прежний.
   */
  setInput(input: MicInput): Promise<boolean> {
    if (inputKey(input) === inputKey(this.input)) return Promise.resolve(true)
    this.input = input
    if (!this.pipeline) {
      // Микрофона ещё нет (открывается или не открылся) — выбранный пробуем
      // сразу, не дожидаясь паузы между повторами.
      this.micFailedAt = 0
      void this.ensurePipeline()
      return Promise.resolve(true)
    }
    this.switching = this.switching.then(() => this.switchTo(input))
    return this.switching
  }

  private async switchTo(input: MicInput): Promise<boolean> {
    // Пока ждали очереди, выбрали другое — этот шаг больше не нужен.
    if (this.destroyed || input !== this.input) return true
    const old = this.pipeline
    if (!old || inputKey(this.pipelineInput) === inputKey(input)) return true
    let next: AudioPipeline
    try {
      next = await createAudioPipeline(input)
    } catch {
      if (this.input === input) this.input = this.pipelineInput
      return false
    }
    if (this.destroyed || input !== this.input || this.pipeline !== old) {
      next.destroy()
      return true
    }
    next.setMuted(this.muted)
    const track = next.stream.getAudioTracks()[0] ?? null
    await Promise.all(
      [...this.peers.values()].flatMap((peer) =>
        peer.pc
          .getSenders()
          .filter((s) => s.track?.kind === 'audio')
          .map((s) => s.replaceTrack(track).catch(() => {}))
      )
    )
    this.pipeline = next
    this.pipelineInput = input
    old.destroy()
    this.attachLocalTracks()
    this.hooks.onMicStatus('ok', next.enhanced)
    return true
  }

  /** Add our processed track to every peer that doesn't send yet. */
  private attachLocalTracks(): void {
    const pipeline = this.pipeline
    if (!pipeline || this.destroyed) return
    for (const peer of this.peers.values()) {
      if (peer.pc.getSenders().some((s) => s.track)) continue
      for (const track of pipeline.stream.getAudioTracks()) {
        try {
          // Reuses the recvonly audio transceiver → sendrecv + renegotiation.
          peer.pc.addTrack(track, pipeline.stream)
        } catch {
          /* connection already closed */
        }
      }
    }
  }

  /** Reconcile peers with the latest snapshot membership. SYNCHRONOUS. */
  syncMembers(remoteIds: string[]): void {
    if (this.destroyed) return
    const want = new Set(remoteIds.filter((id) => id !== this.selfId))
    for (const [peerId] of this.peers) {
      if (!want.has(peerId)) this.closePeer(peerId)
    }
    for (const peerId of want) {
      if (!this.peers.has(peerId)) this.createPeer(peerId)
    }
    this.startTalkPoll()
    void this.ensurePipeline()
  }

  private createPeer(peerId: string): void {
    // No iceServers: LAN-only, host candidates are all we need (and all we send).
    const pc = new RTCPeerConnection({ iceServers: [] })
    const audio = document.createElement('audio')
    audio.autoplay = true
    audio.style.display = 'none'
    audio.dataset.voicePeer = String(peerId)
    document.body.appendChild(audio)

    const peer: Peer = {
      pc,
      audio,
      makingOffer: false,
      ignoreOffer: false,
      // Deterministic politeness: the higher peerId yields on glare.
      polite: this.selfId > peerId,
      talkingTicks: 0,
      talking: false,
      signalChain: Promise.resolve()
    }
    this.peers.set(peerId, peer)

    // Receive-capable from birth; the local track attaches when the mic
    // pipeline resolves (addTrack upgrades this transceiver to sendrecv).
    if (this.pipeline) {
      for (const track of this.pipeline.stream.getAudioTracks()) {
        pc.addTrack(track, this.pipeline.stream)
      }
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' })
    }

    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track])
      void audio.play().catch(() => {})
    }
    pc.onicecandidate = (e) => {
      // null = end-of-candidates marker; forward it, drop non-host candidates.
      if (e.candidate && !isHostCandidate(e.candidate.candidate)) return
      this.hooks.sendSignal({
        t: 'rtc-ice',
        to: peerId,
        candidate: e.candidate ? e.candidate.toJSON() : null
      })
    }
    pc.onnegotiationneeded = () => {
      void (async () => {
        try {
          peer.makingOffer = true
          await pc.setLocalDescription()
          if (!pc.localDescription) return
          this.hooks.sendSignal({
            t: 'rtc-offer',
            to: peerId,
            sdp: mungeOpusSdp(pc.localDescription)
          })
        } catch {
          /* negotiation restarts on the next state change */
        } finally {
          peer.makingOffer = false
        }
      })()
    }
    pc.onconnectionstatechange = () => {
      // On LAN a real failure means the peer is gone; the authoritative signal
      // is the next party-state snapshot, so just let ICE restart via renegotiation.
      if (pc.connectionState === 'failed') {
        try {
          pc.restartIce()
        } catch {
          /* not supported — snapshot reconcile will rebuild */
        }
      }
    }

    // Drain signals that arrived before this peer existed (relative WS
    // delivery order across two sockets is not guaranteed) — in order.
    const queued = this.pendingSignals.get(peerId)
    this.pendingSignals.delete(peerId)
    if (queued) {
      for (const frame of queued) this.enqueueSignal(peer, frame)
    }
  }

  /** Relayed offer/answer/ICE from the signaling socket. */
  handleSignal(frame: MeshSignalIn): void {
    if (this.destroyed) return
    const peer = this.peers.get(frame.from)
    if (!peer) {
      // Peer not created yet (snapshot still in flight) — hold the frames.
      const q = this.pendingSignals.get(frame.from) ?? []
      if (q.length < SIGNAL_QUEUE_MAX) q.push(frame)
      this.pendingSignals.set(frame.from, q)
      return
    }
    this.enqueueSignal(peer, frame)
  }

  /** Per-peer serial processing — negotiation steps must never interleave. */
  private enqueueSignal(peer: Peer, frame: MeshSignalIn): void {
    peer.signalChain = peer.signalChain.then(() =>
      this.processSignal(peer, frame)
    )
  }

  /** Perfect negotiation (polite/impolite) for one relayed frame. */
  private async processSignal(peer: Peer, frame: MeshSignalIn): Promise<void> {
    if (this.destroyed || peer.pc.signalingState === 'closed') return
    const { pc } = peer
    try {
      if (frame.t === 'rtc-ice') {
        try {
          await pc.addIceCandidate(frame.candidate ?? undefined)
        } catch {
          if (!peer.ignoreOffer) throw new Error('addIceCandidate failed')
        }
        return
      }
      if (frame.t === 'rtc-offer') {
        const collision = peer.makingOffer || pc.signalingState !== 'stable'
        peer.ignoreOffer = !peer.polite && collision
        if (peer.ignoreOffer) return
        await pc.setRemoteDescription(frame.sdp)
        await pc.setLocalDescription()
        if (!pc.localDescription) return
        this.hooks.sendSignal({
          t: 'rtc-answer',
          to: frame.from,
          sdp: mungeOpusSdp(pc.localDescription)
        })
        return
      }
      // rtc-answer
      if (pc.signalingState === 'have-local-offer')
        await pc.setRemoteDescription(frame.sdp)
    } catch {
      /* a broken exchange self-heals on the next negotiationneeded/snapshot */
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    this.pipeline?.setMuted(muted)
  }

  private startTalkPoll(): void {
    if (this.talkTimer) return
    this.talkTimer = setInterval(() => {
      // Remote levels via RTP synchronization sources (Chromium supports it).
      for (const [peerId, peer] of this.peers) {
        let level = 0
        for (const receiver of peer.pc.getReceivers()) {
          if (receiver.track.kind !== 'audio') continue
          const sources = receiver.getSynchronizationSources?.() ?? []
          for (const s of sources) {
            if (typeof s.audioLevel === 'number')
              level = Math.max(level, s.audioLevel)
          }
        }
        const next = level > TALK_LEVEL
        peer.talkingTicks = next
          ? TALK_HANGOVER_TICKS
          : Math.max(0, peer.talkingTicks - 1)
        const talking = peer.talkingTicks > 0
        if (talking !== peer.talking) {
          peer.talking = talking
          this.hooks.onTalking(peerId, talking)
        }
      }
      // Self level from the post-gate analyser (silence when muted/gated).
      const analyser = this.pipeline?.analyser ?? null
      if (analyser) {
        const speaking = !this.muted && analyserLevel(analyser) > TALK_LEVEL
        this.selfTicks = speaking
          ? TALK_HANGOVER_TICKS
          : Math.max(0, this.selfTicks - 1)
        const talking = this.selfTicks > 0
        if (talking !== this.selfTalking) {
          this.selfTalking = talking
          this.hooks.onSelfTalking(talking)
        }
      }
    }, TALK_POLL_MS)
  }

  private closePeer(peerId: string): void {
    const peer = this.peers.get(peerId)
    this.pendingSignals.delete(peerId)
    if (!peer) return
    this.peers.delete(peerId)
    try {
      peer.pc.close()
    } catch {
      /* already closed */
    }
    peer.audio.srcObject = null
    peer.audio.remove()
    if (peer.talking) this.hooks.onTalking(peerId, false)
  }

  destroy(): void {
    this.destroyed = true
    for (const peerId of [...this.peers.keys()]) this.closePeer(peerId)
    this.pendingSignals.clear()
    if (this.talkTimer) {
      clearInterval(this.talkTimer)
      this.talkTimer = null
    }
    this.pipeline?.destroy()
    this.pipeline = null
    this.pipelinePromise = null
    if (this.selfTalking) this.hooks.onSelfTalking(false)
  }
}

/** `typ host` = a LAN interface candidate; anything else never leaves the box. */
export function isHostCandidate(candidate: string): boolean {
  return candidate.includes(' typ host')
}

/**
 * Opus quality munge (the "un-squeeze" step): fmtp params in OUR SDP tell the
 * REMOTE encoder what to send us — 96 kbps (Discord-tier speech transparency;
 * LAN bandwidth is free), in-band FEC on, DTX off (it clips first syllables
 * after silence). Both sides munge, so both directions get the treatment.
 */
export const OPUS_FMTP_PARAMS =
  'maxaveragebitrate=96000;useinbandfec=1;usedtx=0;stereo=0;minptime=10'

export function mungeOpusSdp(
  desc: RTCSessionDescriptionInit
): RTCSessionDescriptionInit {
  if (!desc.sdp) return { type: desc.type, sdp: desc.sdp }
  return { type: desc.type, sdp: mungeOpusSdpString(desc.sdp) }
}

export function mungeOpusSdpString(sdp: string): string {
  const rtpmap = sdp.match(/a=rtpmap:(\d+) opus\/48000(?:\/\d+)?/i)
  if (!rtpmap) return sdp
  const pt = rtpmap[1]
  const lines = sdp.split('\r\n')
  const fmtpPrefix = `a=fmtp:${pt} `
  const fmtpIdx = lines.findIndex((l) => l.startsWith(fmtpPrefix))
  if (fmtpIdx >= 0) {
    const existing = lines[fmtpIdx].slice(fmtpPrefix.length)
    const have = new Set(
      existing.split(';').map((kv) => kv.split('=')[0].trim())
    )
    const add = OPUS_FMTP_PARAMS.split(';').filter(
      (kv) => !have.has(kv.split('=')[0])
    )
    if (add.length > 0)
      lines[fmtpIdx] = `${lines[fmtpIdx]};${add.join(';')}`
  } else {
    const rtpmapIdx = lines.findIndex((l) =>
      l.startsWith(`a=rtpmap:${pt} `)
    )
    if (rtpmapIdx >= 0)
      lines.splice(rtpmapIdx + 1, 0, `${fmtpPrefix}${OPUS_FMTP_PARAMS}`)
  }
  return lines.join('\r\n')
}
