import { createRoot } from 'solid-js'
import { tauriNet } from './lib/net'
import { browserDevices } from './lib/voice/devices'
import { VoiceMesh } from './lib/voice/mesh'
import { createVoice } from './stores/voice'

/** Единственный экземпляр стора приложения. */
export const voice = createRoot(() =>
  createVoice({
    net: tauriNet,
    devices: browserDevices,
    createMesh: (selfId, hooks, input) => new VoiceMesh(selfId, hooks, input),
    storage: localStorage,
    // id новый при каждом запуске: в клубах с одним образом диска на все ПК
    // сохранённый id совпал бы у всех, и ПК не видели бы друг друга.
    newId: () => crypto.randomUUID()
  })
)
