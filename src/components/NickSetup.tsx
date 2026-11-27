import { createSignal, Show } from 'solid-js'
import { t } from '../i18n'
import { NICK_MAX } from '../lib/voice/protocol'
import { voice } from '../voice'
import LanguageSwitch from './LanguageSwitch'

/** Ввод ника: при первом запуске и по кнопке в шапке. Здесь же — язык. */
export default function NickSetup(props: { onDone?: () => void; onCancel?: () => void }) {
  const [value, setValue] = createSignal(voice.nick() ?? voice.info()?.username ?? '')
  const [empty, setEmpty] = createSignal(false)

  const submit = (e: Event) => {
    e.preventDefault()
    if (!voice.setNick(value())) {
      setEmpty(true)
      return
    }
    props.onDone?.()
  }

  return (
    <form class="h-full flex flex-col justify-center gap-16px px-24px" onSubmit={submit}>
      <LanguageSwitch />
      <div class="flex flex-col gap-6px">
        <h1 class="text-20px font-semibold">{t('nick.title')}</h1>
        <p class="text-13px text-muted">{t('nick.hint')}</p>
      </div>
      <input
        class="h-44px px-14px rounded-8px bg-card border border-line text-15px text-txt outline-none focus:border-accent"
        maxLength={NICK_MAX}
        value={value()}
        onInput={(e) => {
          setValue(e.currentTarget.value)
          setEmpty(false)
        }}
        ref={(el) => setTimeout(() => el.focus())}
      />
      <Show when={empty()}>
        <span class="text-12px text-busy">{t('nick.empty')}</span>
      </Show>
      <div class="flex gap-8px">
        <button
          type="submit"
          class="h-42px flex-1 rounded-8px bg-accent text-white text-14px font-semibold cursor-pointer hover:opacity-90"
        >
          {t('nick.done')}
        </button>
        <Show when={props.onCancel}>
          <button
            type="button"
            class="h-42px px-16px rounded-8px border border-line text-muted text-14px cursor-pointer hover:text-txt"
            onClick={() => props.onCancel?.()}
          >
            {t('nick.cancel')}
          </button>
        </Show>
      </div>
    </form>
  )
}
