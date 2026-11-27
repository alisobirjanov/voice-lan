import { afterEach, describe, expect, it } from 'vitest'
import { DICTS, type Key, lang, setLang, t } from '.'

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('dictionaries', () => {
  it('uz and en have every key of ru with the same placeholders, nothing empty', () => {
    for (const key of Object.keys(DICTS.ru) as Key[]) {
      for (const l of ['uz', 'en'] as const) {
        expect(DICTS[l][key], `${l}: ${key}`).toBeTruthy()
        expect(placeholders(DICTS[l][key]), `${l}: ${key}`).toEqual(placeholders(DICTS.ru[key]))
      }
    }
  })

  it('no Russian text in the code outside the dictionaries (comments do not count)', () => {
    const files = import.meta.glob<string>('../**/*.{ts,tsx}', {
      query: '?raw',
      import: 'default',
      eager: true
    })
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['../App.tsx', '../components/MicSettings.tsx', '../stores/voice.ts'])
    )
    const offenders: string[] = []
    for (const [path, src] of Object.entries(files)) {
      // './…' — сама папка i18n (словари и названия языков).
      if (path.startsWith('./') || path.endsWith('.test.ts')) continue
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      for (const line of code.split('\n'))
        if (/[Ѐ-ӿ]/.test(line)) offenders.push(`${path}: ${line.trim()}`)
    }
    expect(offenders).toEqual([])
  })
})

describe('t', () => {
  afterEach(() => setLang('ru'))

  it('substitutes params and follows the language at once', () => {
    expect(lang()).toBe('ru')
    expect(t('peers.title', { n: 3 })).toBe('В сети · 3')
    setLang('en')
    expect(t('peers.title', { n: 3 })).toBe('Online · 3')
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem('lan-voice.lang')).toBe('en')
  })
})
