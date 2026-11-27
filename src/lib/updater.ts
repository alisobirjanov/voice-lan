import { check } from '@tauri-apps/plugin-updater'

/**
 * Мост к плагину обновлений Tauri. Стор (stores/update.ts) получает UpdaterPort
 * и не знает про Tauri — поэтому проверяется тестами на поддельном плагине.
 */

export interface FoundUpdate {
  version: string
  /**
   * Скачать и поставить. На Windows приложение тут же закрывается, установщик
   * (без вопросов, только полоска) ставит новую версию и сам её запускает.
   */
  install(): Promise<void>
}

export interface UpdaterPort {
  /** null — обновлений нет. Бросает, если нет сети или ответ битый. */
  check(): Promise<FoundUpdate | null>
}

const CHECK_TIMEOUT_MS = 15_000

export const tauriUpdater: UpdaterPort = {
  async check() {
    const update = await check({ timeout: CHECK_TIMEOUT_MS })
    return update ? { version: update.version, install: () => update.downloadAndInstall() } : null
  }
}
