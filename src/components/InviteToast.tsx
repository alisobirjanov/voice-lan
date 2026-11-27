import { Headphones } from 'lucide-solid'
import { createSignal, onCleanup, Show } from 'solid-js'
import { t } from '../i18n'
import { voice } from '../voice'

/**
 * Входящее приглашение. Живёт до ответа, отмены пригласившим или 30 с
 * (снимает стор); секунды тикают здесь только для показа.
 */
export default function InviteToast() {
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 500)
  onCleanup(() => clearInterval(timer))

  return (
    <Show when={voice.incoming()}>
      {(inv) => (
        <div
          role="alertdialog"
          aria-label={t('invite.aria')}
          class="fixed left-12px right-12px bottom-12px z-40 flex flex-col gap-12px p-14px rounded-10px bg-raised border border-line shadow-lg"
        >
          <div class="flex items-start gap-10px">
            <div class="w-34px h-34px rounded-8px shrink-0 flex items-center justify-center bg-card text-accent">
              <Headphones size={17} />
            </div>
            <div class="flex flex-col gap-2px min-w-0 leading-snug">
              <span class="text-13px font-semibold">
                {t('invite.text', { nick: inv().fromNick, host: inv().fromHost })}
              </span>
              <span class="text-11px text-muted">
                {t('invite.expires', {
                  s: Math.max(0, Math.ceil((inv().expiresAt - now()) / 1000))
                })}
              </span>
            </div>
          </div>
          <div class="flex gap-8px">
            <button
              type="button"
              class="h-38px flex-1 rounded-8px bg-accent text-white text-13px font-semibold cursor-pointer hover:opacity-90"
              onClick={() => voice.accept()}
            >
              {t('invite.accept')}
            </button>
            <button
              type="button"
              class="h-38px flex-1 rounded-8px border border-line text-muted text-13px font-semibold cursor-pointer hover:text-txt"
              onClick={() => voice.decline()}
            >
              {t('invite.decline')}
            </button>
          </div>
        </div>
      )}
    </Show>
  )
}
