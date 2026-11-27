import { ArrowLeft, Headphones } from 'lucide-solid'
import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { type Key, t } from '../i18n'
import { analyserDb, type AudioPipeline, createAudioPipeline } from '../lib/voice/audio-pipeline'
import { GATE_MAX_DB, GATE_MIN_DB, type Suppression } from '../lib/voice/mic-settings'
import { voice } from '../voice'
import LanguageSwitch from './LanguageSwitch'

const SUPPRESSION: { id: Suppression; label: Key; hint: Key }[] = [
  { id: 'strong', label: 'mic.strong', hint: 'mic.strongHint' },
  { id: 'standard', label: 'mic.standard', hint: 'mic.standardHint' },
  { id: 'off', label: 'mic.off', hint: 'mic.offHint' }
]

/** Полоска от GATE_MIN_DB (пусто) до 0 дБ (полная). */
const pct = (db: number) => Math.max(0, Math.min(100, ((db - GATE_MIN_DB) / -GATE_MIN_DB) * 100))
/** Насколько быстро опускается полоска, дБ за кадр. */
const FALL_DB = 1.2

const card = 'flex flex-col gap-12px p-14px rounded-10px bg-card border border-line'

/**
 * Экран «Настройки»: язык и микрофон. Открывается и в пати, и без него. Для проверки свой
 * микрофон с теми же настройками, отдельно от пати: полоска уровня и
 * «Послушать себя». Закрыли экран — проверочный микрофон выключен.
 */
export default function MicSettings(props: { onBack: () => void }) {
  const s = voice.micSettings
  const [test, setTest] = createSignal<AudioPipeline | null>(null)
  const [testFailed, setTestFailed] = createSignal(false)
  const [listen, setListen] = createSignal(false)
  const [level, setLevel] = createSignal(-Infinity)
  /** Ползунок, пока его тянут: отметка двигается сразу, применяется — когда отпустили. */
  const [draftDb, setDraftDb] = createSignal<number | null>(null)
  const threshold = () => draftDb() ?? s().gateDb
  /** Выше порога (или порог выключен) — собеседники слышат. */
  const open = () => !s().gate || level() > threshold()
  let audio!: HTMLAudioElement
  let gen = 0

  // Новые настройки → проверочный микрофон открывается заново; старый работает,
  // пока не готов новый (полоска и «Послушать себя» не прерываются).
  createEffect(
    on(voice.micInput, (input) => {
      const my = ++gen
      createAudioPipeline(input).then(
        (p) => {
          if (my !== gen) return p.destroy()
          test()?.destroy()
          setTest(p)
          setTestFailed(false)
        },
        () => {
          if (my !== gen) return
          test()?.destroy()
          setTest(null)
          setTestFailed(true)
        }
      )
    })
  )

  let raf = requestAnimationFrame(function frame() {
    const meter = test()?.meter
    const db = meter ? analyserDb(meter) : -Infinity
    setLevel((prev) => Math.max(db, prev - FALL_DB))
    raf = requestAnimationFrame(frame)
  })

  createEffect(() => {
    const p = test()
    audio.srcObject = listen() && p ? p.stream : null
    if (audio.srcObject) void audio.play().catch(() => {})
  })

  void voice.loadMicNames()

  onCleanup(() => {
    gen++
    cancelAnimationFrame(raf)
    audio.srcObject = null
    test()?.destroy()
  })

  return (
    <div class="flex flex-col gap-16px">
      <div class="flex items-center gap-8px">
        <button
          type="button"
          aria-label={t('settings.back')}
          title={t('settings.back')}
          class="w-32px h-32px -ml-6px rounded-8px flex items-center justify-center text-muted cursor-pointer hover:text-txt hover:bg-raised"
          onClick={() => props.onBack()}
        >
          <ArrowLeft size={18} />
        </button>
        <h1 class="text-15px font-semibold">{t('settings.title')}</h1>
      </div>

      <section class={card}>
        <span class="text-13px font-semibold">{t('settings.language')}</span>
        <LanguageSwitch />
      </section>

      <section class={card}>
        <label class="flex flex-col gap-4px">
          <span class="text-11px text-muted">{t('mic.label')}</span>
          <select
            class="h-36px px-8px rounded-8px bg-raised border border-line text-13px text-txt outline-none cursor-pointer focus:border-accent"
            onPointerDown={() => void voice.loadMicNames()}
            onFocus={() => void voice.loadMicNames()}
            onChange={(e) => voice.selectMic(e.currentTarget.value || null)}
          >
            <option value="" selected={voice.currentMic() === null}>
              {t('mic.default')}
            </option>
            <For each={voice.mics()}>
              {(m) => (
                <option value={m.id} selected={voice.currentMic() === m.id}>
                  {m.label}
                </option>
              )}
            </For>
          </select>
          <Show when={voice.micMissing()}>
            <span class="text-11px text-[#f0a040]">
              {t('mic.missing')}
            </span>
          </Show>
        </label>

        <div class="flex flex-col gap-6px">
          <span class="text-11px text-muted">{t('mic.test')}</span>
          <div
            class="relative h-10px rounded-full bg-raised overflow-hidden"
            role="meter"
            aria-label={t('mic.meter')}
            aria-valuemin={GATE_MIN_DB}
            aria-valuemax={0}
            aria-valuenow={Math.round(Math.max(GATE_MIN_DB, level()))}
          >
            <div
              class="absolute inset-y-0 left-0 rounded-full"
              classList={{ 'bg-live': open(), 'bg-muted/50': !open() }}
              style={{ width: `${pct(level())}%` }}
            />
            <Show when={s().gate}>
              <div
                class="absolute inset-y-0 w-2px bg-txt"
                style={{ left: `calc(${pct(threshold())}% - 1px)` }}
                title={t('mic.gate')}
              />
            </Show>
          </div>
          <Show when={testFailed()}>
            <span class="text-11px text-[#f0a040]">
              {t('mic.testFailed')}
            </span>
          </Show>
          <Show when={test() && !test()!.meter}>
            <span class="text-11px text-muted">{t('mic.meterUnavailable')}</span>
          </Show>
        </div>

        <button
          type="button"
          aria-pressed={listen() ? 'true' : 'false'}
          class="h-36px rounded-8px border flex items-center justify-center gap-8px text-13px font-semibold cursor-pointer"
          classList={{
            'border-accent text-accent': listen(),
            'border-line text-txt hover:border-muted': !listen()
          }}
          onClick={() => setListen(!listen())}
        >
          <Headphones size={16} />
          {listen() ? t('mic.listenOn') : t('mic.listen')}
        </button>
        <span class="-mt-6px text-11px text-muted">
          {t('mic.listenHint')}
        </span>
        <audio ref={audio} class="hidden" />
      </section>

      <section class={card}>
        <div class="flex flex-col gap-8px">
          <span class="text-13px font-semibold">{t('mic.suppression')}</span>
          <div role="radiogroup" aria-label={t('mic.suppression')} class="grid grid-cols-3 gap-4px p-3px rounded-8px bg-raised">
            <For each={SUPPRESSION}>
              {(o) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={s().suppression === o.id ? 'true' : 'false'}
                  class="h-30px rounded-6px text-12px font-semibold cursor-pointer"
                  classList={{
                    'bg-accent text-white': s().suppression === o.id,
                    'text-muted hover:text-txt': s().suppression !== o.id
                  }}
                  onClick={() => voice.setMicSettings({ suppression: o.id })}
                >
                  {t(o.label)}
                </button>
              )}
            </For>
          </div>
          <span class="text-11px text-muted leading-snug">
            {t(SUPPRESSION.find((o) => o.id === s().suppression)!.hint)}
          </span>
        </div>

        <div class="h-1px bg-line" />

        <Toggle
          label={t('mic.gate')}
          hint={t('mic.gateHint')}
          checked={s().gate}
          onChange={(gate) => voice.setMicSettings({ gate })}
        />
        <div class="flex items-center gap-10px" classList={{ 'opacity-40': !s().gate }}>
          <input
            type="range"
            aria-label={t('mic.gateSlider')}
            class="flex-1 cursor-pointer disabled:cursor-default"
            style={{ 'accent-color': '#4f8cff' }}
            min={GATE_MIN_DB}
            max={GATE_MAX_DB}
            step="1"
            value={threshold()}
            disabled={!s().gate}
            onInput={(e) => setDraftDb(Number(e.currentTarget.value))}
            onChange={(e) => {
              voice.setMicSettings({ gateDb: Number(e.currentTarget.value) })
              setDraftDb(null)
            }}
          />
          <span class="w-52px text-right text-12px tabular-nums text-muted">{t('mic.db', { db: threshold() })}</span>
        </div>

        <div class="h-1px bg-line" />

        <Toggle
          label={t('mic.echo')}
          hint={t('mic.echoHint')}
          checked={s().echoCancellation}
          onChange={(echoCancellation) => voice.setMicSettings({ echoCancellation })}
        />

        <div class="h-1px bg-line" />

        <Toggle
          label={t('mic.agc')}
          hint={t('mic.agcHint')}
          checked={s().autoGainControl}
          onChange={(autoGainControl) => voice.setMicSettings({ autoGainControl })}
        />
      </section>
    </div>
  )
}

function Toggle(props: {
  label: string
  hint: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked ? 'true' : 'false'}
      class="flex items-center gap-12px w-full text-left cursor-pointer"
      onClick={() => props.onChange(!props.checked)}
    >
      <span class="flex flex-col gap-2px flex-1 min-w-0 leading-snug">
        <span class="text-13px font-semibold">{props.label}</span>
        <span class="text-11px text-muted">{props.hint}</span>
      </span>
      <span
        class="relative w-36px h-20px shrink-0 rounded-full transition-colors"
        classList={{ 'bg-accent': props.checked, 'bg-line': !props.checked }}
      >
        <span
          class="absolute top-2px w-16px h-16px rounded-full bg-white transition-all"
          classList={{ 'left-18px': props.checked, 'left-2px': !props.checked }}
        />
      </span>
    </button>
  )
}
