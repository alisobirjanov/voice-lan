/** Настройки микрофона (экран «Настройки микрофона»). */

/** strong — нейросеть RNNoise поверх встроенного; standard — только встроенное. */
export type Suppression = 'strong' | 'standard' | 'off'

export interface MicSettings {
  suppression: Suppression
  echoCancellation: boolean
  autoGainControl: boolean
  /** Порог голоса: тише gateDb в эфир идёт тишина. */
  gate: boolean
  gateDb: number
}

/** Что открывать: микрофон (null — по умолчанию Windows) с настройками. */
export interface MicInput extends MicSettings {
  deviceId: string | null
}

export const GATE_MIN_DB = -80
export const GATE_MAX_DB = -10

/** Как было до настроек — кто ничего не трогал, звук не меняется. */
export const DEFAULT_MIC_SETTINGS: MicSettings = {
  suppression: 'strong',
  echoCancellation: true,
  autoGainControl: true,
  gate: true,
  gateDb: -45
}

const SUPPRESSIONS: readonly string[] = ['strong', 'standard', 'off']

/** Сохранённое → настройки; битое или непонятное поле — по умолчанию. */
export function parseMicSettings(raw: string | null): MicSettings {
  let v: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(raw ?? '')
    if (parsed && typeof parsed === 'object') v = parsed as Record<string, unknown>
  } catch {
    /* нет или битое — по умолчанию */
  }
  const d = DEFAULT_MIC_SETTINGS
  const bool = (x: unknown, def: boolean) => (typeof x === 'boolean' ? x : def)
  const db = v.gateDb
  return {
    suppression: SUPPRESSIONS.includes(v.suppression as string)
      ? (v.suppression as Suppression)
      : d.suppression,
    echoCancellation: bool(v.echoCancellation, d.echoCancellation),
    autoGainControl: bool(v.autoGainControl, d.autoGainControl),
    gate: bool(v.gate, d.gate),
    gateDb:
      typeof db === 'number' && Number.isFinite(db)
        ? Math.round(Math.min(GATE_MAX_DB, Math.max(GATE_MIN_DB, db)))
        : d.gateDb
  }
}

/** Одинаковый ключ — тот же микрофон с теми же настройками. */
export function inputKey(i: MicInput): string {
  return JSON.stringify([
    i.deviceId,
    i.suppression,
    i.echoCancellation,
    i.autoGainControl,
    i.gate,
    i.gateDb
  ])
}
