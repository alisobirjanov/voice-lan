import { Pencil, Settings } from 'lucide-solid'
import { createSignal, onMount, Show } from 'solid-js'
import InviteToast from './components/InviteToast'
import MicSettings from './components/MicSettings'
import NickSetup from './components/NickSetup'
import PartyCard from './components/PartyCard'
import PeerList from './components/PeerList'
import UpdateBanner, { UpdateOverlay } from './components/UpdateBanner'
import { type Key, t } from './i18n'
import type { NetError } from './lib/net'
import { update } from './update'
import { voice } from './voice'

const NET_ERROR_KEY: Record<NetError['code'], Key> = {
  'udp-port-busy': 'net.udpBusy',
  'tcp-failed': 'net.tcpFailed'
}

export default function App() {
  const [editingNick, setEditingNick] = createSignal(false)
  const [settingsOpen, setSettingsOpen] = createSignal(false)
  onMount(() => {
    void voice.start()
    // В `tauri dev` не проверяем: установщик заменил бы разрабатываемую сборку.
    if (import.meta.env.PROD) void update.start()
  })

  return (
    <>
      <Show
        when={voice.nick() && !editingNick()}
        fallback={
          <NickSetup
            onDone={() => setEditingNick(false)}
            onCancel={voice.nick() ? () => setEditingNick(false) : undefined}
          />
        }
      >
        <div class="h-full flex flex-col">
          <header class="h-52px shrink-0 flex items-center justify-between gap-12px px-16px border-b border-line">
            <span class="text-15px font-semibold">LAN Voice</span>
            <div class="flex items-center gap-8px min-w-0">
              <button
                type="button"
                class="flex items-center gap-6px min-w-0 text-13px text-muted cursor-pointer hover:text-txt"
                title={t('header.editNick')}
                onClick={() => setEditingNick(true)}
              >
                <span class="truncate">
                  {voice.nick()} · {voice.info()?.hostname}
                </span>
                <Pencil size={13} class="shrink-0" />
              </button>
              <button
                type="button"
                aria-label={t('header.settings')}
                title={t('header.settings')}
                aria-pressed={settingsOpen() ? 'true' : 'false'}
                class="w-32px h-32px shrink-0 rounded-8px flex items-center justify-center cursor-pointer hover:text-txt hover:bg-raised"
                classList={{ 'text-accent': settingsOpen(), 'text-muted': !settingsOpen() }}
                onClick={() => setSettingsOpen(!settingsOpen())}
              >
                <Settings size={17} />
              </button>
            </div>
          </header>

          <main class="flex-1 overflow-y-auto flex flex-col gap-16px p-16px pb-160px">
            <UpdateBanner />
            <Show when={voice.info()?.error}>
              {(err) => (
                <div class="p-12px rounded-8px border border-busy/50 text-13px text-busy leading-snug">
                  {t(NET_ERROR_KEY[err().code], { port: err().port, detail: err().detail })}
                </div>
              )}
            </Show>
            <Show when={voice.notice()}>
              <div class="px-12px py-8px rounded-8px bg-raised text-13px">{voice.notice()}</div>
            </Show>
            <Show
              when={settingsOpen()}
              fallback={
                <>
                  <Show when={voice.inParty()}>
                    <PartyCard />
                  </Show>
                  <PeerList />
                </>
              }
            >
              <MicSettings onBack={() => setSettingsOpen(false)} />
            </Show>
          </main>
        </div>
        <InviteToast />
      </Show>
      <UpdateOverlay />
    </>
  )
}
