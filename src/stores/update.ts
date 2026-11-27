import { createSignal } from 'solid-js'
import type { FoundUpdate, UpdaterPort } from '../lib/updater'

/**
 * Когда проверять и когда ставить обновление. Установка перезапускает
 * приложение, поэтому разговор в пати она оборвала бы:
 *  - при запуске человек ещё не в пати — найденное обновление ставится сразу;
 *  - во время работы — только по кнопке и не в пати.
 */

/** Повторная проверка во время работы. */
export const RECHECK_MS = 6 * 60 * 60 * 1000

/**
 * idle — обновлений нет; available — есть, ждёт кнопки; installing — ставится
 * (дальше приложение закроется само); failed — не скачалось или не поставилось.
 */
export type UpdatePhase = 'idle' | 'available' | 'installing' | 'failed'

export interface UpdateDeps {
  updater: UpdaterPort
  /** В пати — ставить нельзя. */
  inParty(): boolean
}

export type Update = ReturnType<typeof createUpdate>

export function createUpdate(deps: UpdateDeps) {
  const [phase, setPhase] = createSignal<UpdatePhase>('idle')
  const [version, setVersion] = createSignal<string | null>(null)
  let found: FoundUpdate | null = null
  let timer: ReturnType<typeof setInterval> | null = null

  /** Нет сети или GitHub не ответил — молча, как будто обновлений нет. */
  async function find(): Promise<FoundUpdate | null> {
    try {
      const u = await deps.updater.check()
      if (u) {
        found = u
        setVersion(u.version)
      }
      return u
    } catch {
      return null
    }
  }

  async function install(u: FoundUpdate): Promise<void> {
    setPhase('installing')
    try {
      await u.install()
    } catch {
      setPhase('failed')
    }
  }

  async function recheck(): Promise<void> {
    if (phase() === 'installing') return
    if (await find()) setPhase('available')
  }

  return {
    phase,
    version,
    /** В пати кнопка «Обновить» неактивна. */
    blocked: deps.inParty,

    async start(): Promise<void> {
      const u = await find()
      // Проверка может занять секунды — за это время человек мог принять приглашение.
      if (u && deps.inParty()) setPhase('available')
      else if (u) await install(u)
      timer = setInterval(() => void recheck(), RECHECK_MS)
    },

    /** Кнопка «Обновить» (и повтор после неудачи). */
    installNow(): void {
      if (!found || deps.inParty() || phase() === 'installing') return
      void install(found)
    },

    stop(): void {
      if (timer) clearInterval(timer)
    }
  }
}
