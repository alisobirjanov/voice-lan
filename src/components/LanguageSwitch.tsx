import { For } from 'solid-js'
import { LANGS, lang, setLang, t } from '../i18n'

/** Русский · Oʻzbekcha · English — на первом экране и в настройках. */
export default function LanguageSwitch() {
  return (
    <div
      role="radiogroup"
      aria-label={t('settings.language')}
      class="grid grid-cols-3 gap-4px p-3px rounded-8px bg-raised"
    >
      <For each={LANGS}>
        {(l) => (
          <button
            type="button"
            role="radio"
            lang={l.id}
            aria-checked={lang() === l.id ? 'true' : 'false'}
            class="h-30px rounded-6px text-12px font-semibold cursor-pointer"
            classList={{
              'bg-accent text-white': lang() === l.id,
              'text-muted hover:text-txt': lang() !== l.id
            }}
            onClick={() => setLang(l.id)}
          >
            {l.name}
          </button>
        )}
      </For>
    </div>
  )
}
