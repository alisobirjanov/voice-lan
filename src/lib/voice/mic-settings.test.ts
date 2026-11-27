import { describe, expect, it } from 'vitest'
import { DEFAULT_MIC_SETTINGS, inputKey, parseMicSettings } from './mic-settings'

describe('parseMicSettings', () => {
  it('nothing saved or broken → defaults', () => {
    expect(parseMicSettings(null)).toEqual(DEFAULT_MIC_SETTINGS)
    expect(parseMicSettings('{oops')).toEqual(DEFAULT_MIC_SETTINGS)
    expect(parseMicSettings('42')).toEqual(DEFAULT_MIC_SETTINGS)
    expect(parseMicSettings('[]')).toEqual(DEFAULT_MIC_SETTINGS)
  })

  it('keeps valid fields, replaces unknown ones with defaults', () => {
    expect(
      parseMicSettings(
        JSON.stringify({ suppression: 'off', echoCancellation: false, autoGainControl: 'yes', gate: false, gateDb: -60 })
      )
    ).toEqual({ suppression: 'off', echoCancellation: false, autoGainControl: true, gate: false, gateDb: -60 })
    expect(parseMicSettings(JSON.stringify({ suppression: 'krisp' })).suppression).toBe('strong')
  })

  it('threshold is clamped to the slider range and rounded', () => {
    expect(parseMicSettings(JSON.stringify({ gateDb: -200 })).gateDb).toBe(-80)
    expect(parseMicSettings(JSON.stringify({ gateDb: 5 })).gateDb).toBe(-10)
    expect(parseMicSettings(JSON.stringify({ gateDb: -33.6 })).gateDb).toBe(-34)
    expect(parseMicSettings(JSON.stringify({ gateDb: null })).gateDb).toBe(-45)
  })
})

describe('inputKey', () => {
  it('same device and settings → same key, any difference → different', () => {
    const a = { deviceId: 'h1', ...DEFAULT_MIC_SETTINGS }
    expect(inputKey({ ...a })).toBe(inputKey(a))
    expect(inputKey({ ...a, gateDb: -46 })).not.toBe(inputKey(a))
    expect(inputKey({ ...a, deviceId: null })).not.toBe(inputKey(a))
  })
})
