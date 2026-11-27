import { LogOut, Mic, MicOff } from 'lucide-solid'
import { For, Show } from 'solid-js'
import { t } from '../i18n'
import { voice } from '../voice'
import Avatar from './Avatar'

/**
 * Пати, в котором я сейчас: участники (кольцо «говорит», значок «микрофон
 * выключен»), предупреждение о микрофоне, кнопки «Микрофон» и «Выйти».
 * Перенесено из киоска (components/party/PartyCard), без пикера: звать людей
 * теперь можно прямо из списка «В сети».
 */
export default function PartyCard() {
  return (
    <section class="flex flex-col gap-12px p-14px rounded-10px bg-card border border-line">
      <div class="flex items-center justify-between">
        <span class="text-14px font-semibold">{t('party.title')}</span>
        <Show when={voice.micEnhanced()}>
          <span class="text-10px tracking-[1px] uppercase text-live" title={t('party.cleanHint')}>
            {t('party.clean')}
          </span>
        </Show>
      </div>

      <div class="flex flex-col gap-8px">
        <For each={voice.members()}>
          {(m) => (
            <div class="flex items-center gap-10px min-w-0">
              <Avatar nick={m.nick} talking={m.talking} />
              <div class="flex flex-col min-w-0 flex-1 leading-tight">
                <span class="text-13px font-semibold truncate">
                  {m.nick}
                  <Show when={m.isSelf}>
                    <span class="text-muted font-normal"> {t('party.you')}</span>
                  </Show>
                </span>
                <span class="text-11px text-muted truncate">{m.host}</span>
              </div>
              <Show when={m.muted}>
                <MicOff size={15} class="text-busy shrink-0" />
              </Show>
            </div>
          )}
        </For>
      </div>

      <Show when={voice.members().length === 1}>
        <p class="text-12px text-muted">{t('party.alone')}</p>
      </Show>

      <Show when={voice.micMissing()}>
        <span class="text-11px text-[#f0a040]">
          {t('mic.missing')}
        </span>
      </Show>

      <Show when={voice.micWarning()}>
        <div class="text-12px leading-snug text-[#f0a040] border border-[#f0a040]/40 rounded-8px px-10px py-8px">
          {voice.micWarning()}
        </div>
      </Show>

      <div class="flex items-center gap-8px">
        <button
          type="button"
          aria-pressed={voice.muted() ? 'true' : 'false'}
          class="h-38px flex-1 rounded-8px border flex items-center justify-center gap-8px text-13px font-semibold cursor-pointer"
          classList={{
            'border-busy text-busy': voice.muted(),
            'border-line text-txt hover:border-muted': !voice.muted()
          }}
          onClick={() => voice.toggleMute()}
        >
          <Show when={voice.muted()} fallback={<Mic size={16} />}>
            <MicOff size={16} />
          </Show>
          {voice.muted() ? t('party.muted') : t('party.mic')}
        </button>
        <button
          type="button"
          aria-label={t('party.leave')}
          title={t('party.leave')}
          class="w-38px h-38px rounded-8px border border-line flex items-center justify-center text-muted cursor-pointer hover:text-busy hover:border-busy"
          onClick={() => voice.leave()}
        >
          <LogOut size={16} />
        </button>
      </div>
    </section>
  )
}
