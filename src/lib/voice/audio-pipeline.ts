import type { MicInput } from './mic-settings'

export type MicStatus = 'idle' | 'ok' | 'denied' | 'no-device' | 'error'

/**
 * Microphone capture + the "clean voice" chain (the Discord stack):
 *
 *   getUserMedia (Chromium AEC + NS + AGC, 48 kHz mono)
 *     → RNNoise AudioWorklet (ML noise suppression — the open Krisp analogue)
 *     → meter AnalyserNode (level BEFORE the gate — the settings screen bar)
 *     → NoiseGate AudioWorklet (full silence between phrases, Discord's
 *       "input sensitivity")
 *     → AnalyserNode (self "talking" indicator — post-gate, so closed gate
 *       reads as silence)
 *     → MediaStreamDestination → the track handed to every RTCPeerConnection.
 *
 * Настройки микрофона (MicInput) включают и выключают звенья: AEC/NS/AGC —
 * параметры захвата, RNNoise — только при suppression 'strong', порог — при
 * gate. По умолчанию цепочка та же, что в киоске.
 *
 * Worklets/WASM come from @sapphi-red/web-noise-suppressor, imported
 * DYNAMICALLY with Vite `?url` so the binaries are bundled into dist (offline
 * kiosk) and never touch the vitest/jsdom environment. Every enhancement is
 * best-effort: if the AudioContext or the worklets fail, the raw (still
 * AEC/NS/AGC-processed) track is used — the party works, just less "Krisp".
 */

export interface AudioPipeline {
  /** The track to publish into peer connections. */
  stream: MediaStream
  /** True when RNNoise is live (false = выключен в настройках или raw fallback). */
  enhanced: boolean
  /** Post-gate analyser for the local talking indicator (null in raw fallback). */
  analyser: AnalyserNode | null
  /** Уровень перед порогом — полоска на экране настроек (null in raw fallback). */
  meter: AnalyserNode | null
  /** Mute at the SOURCE: disables both raw and processed tracks. */
  setMuted(muted: boolean): void
  destroy(): void
}

/** Gate tuning: hold through short pauses (порог — из настроек). */
const GATE_HOLD_MS = 200

/** `input.deviceId` — конкретный микрофон; null — микрофон Windows по умолчанию. */
export async function createAudioPipeline(input: MicInput): Promise<AudioPipeline> {
  let raw: MediaStream
  try {
    // Обработка — строго (exact) и все три сразу. Пока тот же микрофон открыт
    // другой дорожкой (старая при смене настроек, проверка на экране настроек),
    // WebView2 на мягкие значения отдаёт уже открытый захват с ЕГО обработкой:
    // «шумоподавление выкл» молча остаётся включённым (проверено 2026-11-16).
    raw = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(input.deviceId ? { deviceId: { exact: input.deviceId } } : {}),
        echoCancellation: { exact: input.echoCancellation },
        noiseSuppression: { exact: input.suppression !== 'off' },
        autoGainControl: { exact: input.autoGainControl },
        channelCount: 1,
        sampleRate: 48000
      }
    })
  } catch (err) {
    throw classifyMicError(err)
  }
  for (const track of raw.getAudioTracks()) {
    // Hint the encoder pipeline that this is speech, not music.
    try {
      track.contentHint = 'speech'
    } catch {
      /* older engines: read-only */
    }
  }

  let ctx: AudioContext | null = null
  let rnnoise: { destroy(): void } | null = null
  let analyser: AnalyserNode | null = null
  let meter: AnalyserNode | null = null
  let outStream = raw
  let enhanced = false
  try {
    // RNNoise assumes 48 kHz — pin the context to it.
    ctx = new AudioContext({ sampleRate: 48000 })
    const chain: AudioNode[] = [ctx.createMediaStreamSource(raw)]
    const useRnnoise = input.suppression === 'strong'
    // Модули шумодава грузим, только если нужно хоть одно их звено.
    const lib = useRnnoise || input.gate ? await loadSuppressor() : null
    if (lib && useRnnoise) {
      const wasmBinary = await lib.loadRnnoise({
        url: lib.rnnoiseWasmPath,
        simdUrl: lib.rnnoiseWasmSimdPath
      })
      await ctx.audioWorklet.addModule(lib.rnnoiseWorkletPath)
      const rnnoiseNode = new lib.RnnoiseWorkletNode(ctx, {
        wasmBinary,
        maxChannels: 1
      })
      rnnoise = rnnoiseNode
      chain.push(rnnoiseNode)
    }
    meter = ctx.createAnalyser()
    meter.fftSize = 512
    chain.push(meter)
    if (lib && input.gate) {
      await ctx.audioWorklet.addModule(lib.noiseGateWorkletPath)
      chain.push(
        new lib.NoiseGateWorkletNode(ctx, {
          openThreshold: input.gateDb,
          holdMs: GATE_HOLD_MS,
          maxChannels: 1
        })
      )
    }
    analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    const destination = ctx.createMediaStreamDestination()
    chain.push(analyser, destination)
    for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i])

    for (const track of destination.stream.getAudioTracks()) {
      try {
        track.contentHint = 'speech'
      } catch {
        /* ignore */
      }
    }
    outStream = destination.stream
    enhanced = rnnoise !== null
  } catch {
    // Worklet/WASM/AudioContext failed — degrade to the raw Chromium chain.
    if (ctx) {
      void ctx.close().catch(() => {})
      ctx = null
    }
    rnnoise = null
    analyser = null
    meter = null
    outStream = raw
    enhanced = false
  }

  return {
    stream: outStream,
    enhanced,
    analyser,
    meter,
    setMuted(muted: boolean) {
      // Disable at BOTH ends of the chain — the peer receives silence and the
      // raw device stops feeding the worklets (belt and braces for privacy).
      for (const t of raw.getAudioTracks()) t.enabled = !muted
      if (outStream !== raw)
        for (const t of outStream.getAudioTracks()) t.enabled = !muted
    },
    destroy() {
      for (const t of raw.getAudioTracks()) t.stop()
      if (outStream !== raw) for (const t of outStream.getAudioTracks()) t.stop()
      rnnoise?.destroy()
      if (ctx) void ctx.close().catch(() => {})
    }
  }
}

/** RMS of the analyser signal, 0..~1 — drives the self talking indicator. */
export function analyserLevel(analyser: AnalyserNode): number {
  const buf = new Uint8Array(analyser.fftSize)
  analyser.getByteTimeDomainData(buf)
  let sum = 0
  for (const v of buf) {
    const centered = (v - 128) / 128
    sum += centered * centered
  }
  return Math.sqrt(sum / buf.length)
}

/**
 * Уровень в дБ, как его меряет порог (RMS → 20·log10). Float, а не байты:
 * у байтового замера шаг 1/128, всё тише −42 дБ читалось бы как тишина.
 */
export function analyserDb(analyser: AnalyserNode): number {
  const buf = new Float32Array(analyser.fftSize)
  analyser.getFloatTimeDomainData(buf)
  let sum = 0
  for (const v of buf) sum += v * v
  const rms = Math.sqrt(sum / buf.length)
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity
}

/** Worklets/WASM come in as URLs so they are bundled into dist (offline). */
async function loadSuppressor() {
  const [
    { loadRnnoise, NoiseGateWorkletNode, RnnoiseWorkletNode },
    { default: rnnoiseWasmPath },
    { default: rnnoiseWasmSimdPath },
    { default: rnnoiseWorkletPath },
    { default: noiseGateWorkletPath }
  ] = await Promise.all([
    import('@sapphi-red/web-noise-suppressor'),
    import('@sapphi-red/web-noise-suppressor/rnnoise.wasm?url'),
    import('@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url'),
    import('@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url'),
    import('@sapphi-red/web-noise-suppressor/noiseGateWorklet.js?url')
  ])
  return {
    loadRnnoise,
    NoiseGateWorkletNode,
    RnnoiseWorkletNode,
    rnnoiseWasmPath,
    rnnoiseWasmSimdPath,
    rnnoiseWorkletPath,
    noiseGateWorkletPath
  }
}

/** Map a getUserMedia failure to a MicStatus the UI can explain. */
function classifyMicError(err: unknown): Error & { micStatus: MicStatus } {
  const name = (err as { name?: string } | null)?.name ?? ''
  const status: MicStatus =
    name === 'NotAllowedError' || name === 'SecurityError'
      ? 'denied'
      : name === 'NotFoundError' || name === 'OverconstrainedError'
        ? 'no-device'
        : 'error'
  const e = new Error(`microphone unavailable: ${name || 'unknown'}`) as Error & {
    micStatus: MicStatus
  }
  e.micStatus = status
  return e
}
