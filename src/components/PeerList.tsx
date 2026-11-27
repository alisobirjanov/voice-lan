import { For, Match, Show, Switch } from 'solid-js'
import { t } from '../i18n'
import { voice } from '../voice'
import Avatar from './Avatar'

/**
 * Список «В сети»: ПК, где запущен LAN Voice (пакет «я тут» не старше 5 с).
 * Вырос из пикера приглашений киоска; «Позвать» сам создаёт пати, если его нет.
 */
export default function PeerList() {
  return (
    <section class="flex flex-col gap-8px">
      <h2 class="text-12px uppercase tracking-[1px] text-muted">
        {t('peers.title', { n: voice.rows().length })}
      </h2>
      <Show
        when={voice.rows().length > 0}
        fallback={
          <div class="flex flex-col gap-6px p-14px rounded-10px border border-dashed border-line text-13px text-muted leading-snug">
            <span class="text-txt">{t('peers.emptyTitle')}</span>
            <span>{t('peers.emptyRun')}</span>
            <span>{t('peers.emptyFirewall')}</span>
          </div>
        }
      >
        <div class="flex flex-col gap-4px">
          <For each={voice.rows()}>
            {(row) => (
              <div class="flex items-center gap-10px min-w-0 px-10px py-8px rounded-8px bg-card">
                <Avatar nick={row.nick} />
                <div class="flex flex-col min-w-0 flex-1 leading-tight">
                  <span class="text-13px font-semibold truncate">{row.nick}</span>
                  <span class="text-11px text-muted truncate">{row.host}</span>
                </div>
                <Switch>
                  <Match when={row.status === 'free'}>
                    <button
                      type="button"
                      class="h-30px px-12px rounded-8px bg-accent text-white text-12px font-semibold cursor-pointer shrink-0 hover:opacity-90 disabled:opacity-40 disabled:cursor-default"
                      disabled={voice.partyFull()}
                      title={voice.partyFull() ? t('peers.partyFull') : undefined}
                      onClick={() => voice.invite(row.id)}
                    >
                      {t('peers.invite')}
                    </button>
                  </Match>
                  <Match when={row.status === 'pending'}>
                    <span class="text-11px text-muted shrink-0">{t('peers.pending')}</span>
                  </Match>
                  <Match when={row.status === 'member'}>
                    <span class="text-11px text-live shrink-0">{t('peers.member')}</span>
                  </Match>
                  <Match when={row.status === 'busy'}>
                    <span class="text-11px text-muted shrink-0">
                      {t('peers.busy', { n: row.partySize })}
                    </span>
                  </Match>
                </Switch>
              </div>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}
