import { Download, LoaderCircle } from 'lucide-solid'
import { Show } from 'solid-js'
import { t } from '../i18n'
import { update } from '../update'

/** «Вышла версия X — Обновить» (или «не удалось») вверху главного экрана. */
export default function UpdateBanner() {
  return (
    <Show when={update.phase() === 'available' || update.phase() === 'failed'}>
      <div class="flex items-center gap-10px px-12px py-10px rounded-8px border border-accent/40 bg-accent/10">
        <Download size={16} class="shrink-0 text-accent" />
        <div class="flex flex-col min-w-0 flex-1 leading-snug">
          <span class="text-13px font-semibold">
            {update.phase() === 'failed'
              ? t('update.failed')
              : t('update.available', { version: update.version() ?? '' })}
          </span>
          <Show when={update.blocked()}>
            <span class="text-11px text-muted">{t('update.afterParty')}</span>
          </Show>
        </div>
        <button
          type="button"
          disabled={update.blocked()}
          class="h-30px px-12px rounded-8px bg-accent text-white text-12px font-semibold cursor-pointer shrink-0 hover:opacity-90 disabled:opacity-40 disabled:cursor-default"
          onClick={() => update.installNow()}
        >
          {t('update.install')}
        </button>
      </div>
    </Show>
  )
}

/** Пока ставится обновление — экран поверх всего: приложение сейчас закроется само. */
export function UpdateOverlay() {
  return (
    <Show when={update.phase() === 'installing'}>
      <div
        role="status"
        class="fixed inset-0 z-50 flex flex-col items-center justify-center gap-10px px-24px bg-bg text-center"
      >
        <LoaderCircle size={28} class="spin text-accent" />
        <span class="text-15px font-semibold">
          {t('update.installing', { version: update.version() ?? '' })}
        </span>
        <span class="text-12px text-muted">{t('update.installingHint')}</span>
      </div>
    </Show>
  )
}
