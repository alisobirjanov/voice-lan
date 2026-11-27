import { createSignal } from 'solid-js'
import { en } from './en'
import { type Key, ru } from './ru'
import { uz } from './uz'

/**
 * Три языка окна. Язык — сигнал: `t()` в разметке и мемо пересчитывается
 * сразу при смене, без перезагрузки страницы (она выкинула бы из пати).
 */

export type { Key }
export type Lang = 'ru' | 'uz' | 'en'
export type Params = Record<string, string | number>

/** Названия — на своём языке, чтобы их узнал тот, кто не читает текущий. */
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'ru', name: 'Русский' },
  { id: 'uz', name: 'Oʻzbekcha' },
  { id: 'en', name: 'English' }
]

export const DICTS: Record<Lang, Record<Key, string>> = { ru, uz, en }

const LANG_KEY = 'lan-voice.lang'

function savedLang(): Lang {
  const v = localStorage.getItem(LANG_KEY)
  return v === 'uz' || v === 'en' ? v : 'ru'
}

const [lang, writeLang] = createSignal<Lang>(savedLang())
document.documentElement.lang = lang()

export { lang }

/** Выбор языка; запоминается на этом ПК. */
export function setLang(next: Lang): void {
  localStorage.setItem(LANG_KEY, next)
  document.documentElement.lang = next
  writeLang(next)
}

/** Текст на текущем языке; `{name}` заменяется из params. */
export function t(key: Key, params?: Params): string {
  const text = DICTS[lang()][key]
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m
  )
}
