import { t } from '../../i18n'

/**
 * Микрофоны: список для выбора и правило «какой сейчас использовать».
 * Чистые функции + порт к браузеру (DevicesPort), чтобы стор проверялся
 * тестами на поддельных устройствах.
 */

export interface RawDevice {
  deviceId: string
  kind: string
  label: string
}

export interface MicOption {
  id: string
  label: string
}

// Chromium на Windows добавляет два ярлыка поверх настоящих устройств:
// «По умолчанию» и «Связь». Первый у нас — отдельный пункт, второй лишний.
const PSEUDO_IDS = new Set(['default', 'communications', ''])

/** Настоящие микрофоны для списка. Без имени (нет разрешения) — «Микрофон N». */
export function micOptions(raw: RawDevice[]): MicOption[] {
  const out: MicOption[] = []
  for (const d of raw) {
    if (d.kind !== 'audioinput' || PSEUDO_IDS.has(d.deviceId)) continue
    if (out.some((o) => o.id === d.deviceId)) continue
    out.push({ id: d.deviceId, label: d.label.trim() || t('mic.unnamed', { n: out.length + 1 }) })
  }
  return out
}

/** Имён ещё нет: до первого разрешения браузер прячет их (и даже id). */
export function needsLabels(raw: RawDevice[]): boolean {
  return raw.some((d) => d.kind === 'audioinput' && (!d.label || !d.deviceId))
}

/** Выбранный, если он подключён, иначе по умолчанию (null). */
export function effectiveMic(saved: string | null, options: MicOption[]): string | null {
  return saved && options.some((o) => o.id === saved) ? saved : null
}

export interface DevicesPort {
  list(): Promise<RawDevice[]>
  onChange(cb: () => void): void
  /** Коротко открыть микрофон, чтобы браузер отдал имена устройств. */
  probe(): Promise<void>
}

export const browserDevices: DevicesPort = {
  async list() {
    try {
      return await navigator.mediaDevices.enumerateDevices()
    } catch {
      return []
    }
  },
  onChange(cb) {
    navigator.mediaDevices?.addEventListener('devicechange', cb)
  },
  async probe() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      for (const t of s.getTracks()) t.stop()
    } catch {
      /* нет микрофона или доступа — останутся «Микрофон N» */
    }
  }
}
