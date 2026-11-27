import { describe, expect, it } from 'vitest'
import { effectiveMic, micOptions, needsLabels, type RawDevice } from './devices'

const mic = (deviceId: string, label: string): RawDevice => ({ deviceId, kind: 'audioinput', label })

describe('micOptions', () => {
  it('keeps real microphones, drops Windows pseudo-devices, speakers and duplicates', () => {
    const raw: RawDevice[] = [
      mic('default', 'По умолчанию - Микрофон (Realtek)'),
      mic('communications', 'Связь - Микрофон (Realtek)'),
      mic('a1', 'Микрофон (Realtek)'),
      { deviceId: 'o1', kind: 'audiooutput', label: 'Динамики' },
      mic('b2', 'Гарнитура (HyperX)'),
      mic('a1', 'Микрофон (Realtek)')
    ]
    expect(micOptions(raw)).toEqual([
      { id: 'a1', label: 'Микрофон (Realtek)' },
      { id: 'b2', label: 'Гарнитура (HyperX)' }
    ])
  })

  it('numbers microphones without a name', () => {
    expect(micOptions([mic('a1', ''), mic('b2', ' ')])).toEqual([
      { id: 'a1', label: 'Микрофон 1' },
      { id: 'b2', label: 'Микрофон 2' }
    ])
  })
})

describe('needsLabels', () => {
  it('true before permission (empty id/label), false after', () => {
    expect(needsLabels([mic('', '')])).toBe(true)
    expect(needsLabels([mic('a1', 'Микрофон')])).toBe(false)
    expect(needsLabels([])).toBe(false)
  })
})

describe('effectiveMic', () => {
  const options = [{ id: 'a1', label: 'A' }]
  it('selected if connected, otherwise default', () => {
    expect(effectiveMic('a1', options)).toBe('a1')
    expect(effectiveMic('gone', options)).toBeNull()
    expect(effectiveMic(null, options)).toBeNull()
  })
})
