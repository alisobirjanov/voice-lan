import { createRoot } from 'solid-js'
import { tauriUpdater } from './lib/updater'
import { createUpdate } from './stores/update'
import { voice } from './voice'

/** Единственный экземпляр: автообновление приложения (stores/update.ts). */
export const update = createRoot(() =>
  createUpdate({ updater: tauriUpdater, inParty: voice.inParty })
)
