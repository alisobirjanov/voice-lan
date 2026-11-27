import { createRoot, createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoundUpdate, UpdaterPort } from '../lib/updater'
import { createUpdate, RECHECK_MS, type Update } from './update'

/** Поддельный плагин: что вернёт проверка и чем кончится установка. */
class FakeUpdater implements UpdaterPort {
  next: string | null = null
  offline = false
  installFails = false
  installed: string[] = []
  async check(): Promise<FoundUpdate | null> {
    if (this.offline) throw new Error('network')
    const version = this.next
    if (!version) return null
    return {
      version,
      install: async () => {
        if (this.installFails) throw new Error('download failed')
        this.installed.push(version)
      }
    }
  }
}

describe('auto update', () => {
  let updater: FakeUpdater
  let setInParty: (v: boolean) => void
  let update: Update
  let dispose: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    updater = new FakeUpdater()
    createRoot((d) => {
      dispose = d
      const [inParty, set] = createSignal(false)
      setInParty = set
      update = createUpdate({ updater, inParty })
    })
  })
  afterEach(() => {
    update.stop()
    dispose()
    vi.useRealTimers()
  })

  it('found at startup → installs right away', async () => {
    updater.next = '0.2.1'
    await update.start()
    expect(updater.installed).toEqual(['0.2.1'])
    expect(update.phase()).toBe('installing')
    expect(update.version()).toBe('0.2.1')
  })

  it('no network at startup → silently idle', async () => {
    updater.next = '0.2.1'
    updater.offline = true
    await update.start()
    expect(update.phase()).toBe('idle')
    expect(updater.installed).toEqual([])
  })

  it('already in a party when the check returns → only offers, never installs', async () => {
    updater.next = '0.2.1'
    setInParty(true)
    await update.start()
    expect(update.phase()).toBe('available')
    expect(updater.installed).toEqual([])
  })

  it('found while running → banner; button is blocked in a party, works after leaving', async () => {
    await update.start()
    expect(update.phase()).toBe('idle')
    updater.next = '0.3.0'
    setInParty(true)
    await vi.advanceTimersByTimeAsync(RECHECK_MS)
    expect(update.phase()).toBe('available')
    expect(update.version()).toBe('0.3.0')
    expect(updater.installed).toEqual([])

    expect(update.blocked()).toBe(true)
    update.installNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(updater.installed).toEqual([])

    setInParty(false)
    expect(update.blocked()).toBe(false)
    update.installNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(updater.installed).toEqual(['0.3.0'])
  })

  it('install failed → says so, keeps running, the button retries', async () => {
    updater.next = '0.2.1'
    updater.installFails = true
    await update.start()
    expect(update.phase()).toBe('failed')
    updater.installFails = false
    update.installNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(updater.installed).toEqual(['0.2.1'])
  })
})
