import { useEffect, useState } from 'preact/hooks'
import { SYNC_ERROR_KEY, isSyncOn, setSyncOn, type Settings } from '../lib/settings'
import type { TemplateStore } from '../lib/templates'
import type { BannerRule, ReportInput } from '../shared/types'
import { BannersPanel } from './banners-panel'
import { IntegrationsPanel } from './integrations-panel'
import { TemplatesPanel } from './templates-panel'

const SHORTCUTS_URL = 'chrome://extensions/shortcuts'

type Props = {
  settings: Settings
  onChange: (next: Settings) => void
  onClose: () => void
  onClearCaptured: () => void
  templates: TemplateStore
  onTemplates: (store: TemplateStore) => void
  banners: BannerRule[]
  onBanners: (rules: BannerRule[]) => void
  tabUrl: string
  preview: ReportInput
}

function choiceClass(active: boolean): string {
  return `rounded-2xl border px-2 py-2 text-sm font-extrabold ${active ? 'border-violet-500 bg-violet-50 text-violet-800' : 'border-slate-200 text-slate-600'}`
}

export function SettingsPanel({ settings, onChange, onClose, onClearCaptured, templates, onTemplates, banners, onBanners, tabUrl, preview }: Props) {
  const [syncOn, setSync] = useState(true)
  const [syncError, setSyncError] = useState('')
  const [commands, setCommands] = useState<chrome.commands.Command[]>([])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    chrome.commands
      .getAll()
      .then((all) =>
          // Chrome gives the built-in _execute_action (open the panel) no description, so name it here.
          setCommands(
            all
              .map((command) => (command.name === '_execute_action' ? { ...command, description: 'Open Peekaboo' } : command))
              .filter((command) => command.name && command.description),
          ),
        )
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    void isSyncOn().then(setSync)
    const read = () => chrome.storage.local.get(SYNC_ERROR_KEY).then((stored) => setSyncError((stored[SYNC_ERROR_KEY] as string | undefined) ?? ''))
    void read()
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[SYNC_ERROR_KEY]) void read()
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  function copyShortcutsUrl() {
    // chrome:// pages cannot be opened from an extension link, so offer the address to paste.
    navigator.clipboard
      .writeText(SHORTCUTS_URL)
      .then(() => setCopied(true))
      .catch(() => undefined)
  }

  return (
    <div className="fixed inset-0 z-20" role="dialog" aria-label="Settings">
      <button type="button" className="absolute inset-0 bg-slate-900/40" aria-label="Close settings" onClick={onClose} />
      <div className="absolute inset-x-3 top-16 max-h-[80vh] overflow-y-auto rounded-[24px] bg-white p-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold">Settings</h2>
          <button type="button" className="text-sm font-extrabold text-slate-400" onClick={onClose}>
            Done
          </button>
        </div>
        <p className="mt-1 text-xs font-semibold text-slate-500">Peekaboo {chrome.runtime.getManifest().version}. Nothing is uploaded.</p>
        <fieldset className="mt-4">
          <legend className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Recording length</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {[30, 60].map((seconds) => (
              <button
                key={seconds}
                type="button"
                className={choiceClass(settings.recordSeconds === seconds)}
                aria-pressed={settings.recordSeconds === seconds}
                onClick={() => onChange({ ...settings, recordSeconds: seconds as 30 | 60 })}
              >
                {seconds} seconds
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-4">
          <legend className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">When the limit hits</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" className={choiceClass(settings.recordMode === 'max')} aria-pressed={settings.recordMode === 'max'} onClick={() => onChange({ ...settings, recordMode: 'max' })}>
              Stop
            </button>
            <button type="button" className={choiceClass(settings.recordMode === 'rolling')} aria-pressed={settings.recordMode === 'rolling'} onClick={() => onChange({ ...settings, recordMode: 'rolling' })}>
              Keep latest clip
            </button>
          </div>
          <p className="mt-2 text-[11px] font-semibold leading-relaxed text-slate-500">
            Rolling starts a fresh clip each interval and saves the newest one when you stop. A clip stopped in its first moments keeps the previous one instead.
          </p>
        </fieldset>
        <fieldset className="mt-4">
          <legend className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Last seconds of activity</legend>
          <label className="mt-2 flex items-center gap-2 text-xs font-bold text-slate-700">
            <input type="checkbox" data-testid="buffer-on" checked={settings.bufferOn} onChange={(event) => onChange({ ...settings, bufferOn: event.currentTarget.checked })} />
            Keep the last {settings.bufferSeconds} seconds of activity
          </label>
          {settings.bufferOn && (
            <div className="mt-2 grid grid-cols-3 gap-2">
              {[15, 30, 60].map((seconds) => (
                <button key={seconds} type="button" className={choiceClass(settings.bufferSeconds === seconds)} aria-pressed={settings.bufferSeconds === seconds} onClick={() => onChange({ ...settings, bufferSeconds: seconds as 15 | 30 | 60 })}>
                  {seconds} s
                </button>
              ))}
            </div>
          )}
          <p className="mt-2 text-[11px] font-semibold leading-relaxed text-slate-500">
            Stays in memory on each tab. Steps and logs only, no video. No page content values. Turn off anytime.
          </p>
        </fieldset>
        <IntegrationsPanel />
        <TemplatesPanel store={templates} onChange={onTemplates} preview={preview} />
        <BannersPanel rules={banners} onChange={onBanners} tabUrl={tabUrl} />
        <section className="mt-4" data-testid="shortcuts">
          <h3 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Keyboard shortcuts</h3>
          <ul className="mt-2 space-y-1">
            {commands.map((command) => (
              <li key={command.name} className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700">
                <span>{command.description}</span>
                {command.shortcut ? (
                  <kbd className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">{command.shortcut}</kbd>
                ) : (
                  // Chrome leaves a suggested key unset when another extension or Chrome itself already uses it.
                  <span data-testid="shortcut-not-set" className="rounded-lg bg-amber-100 px-2 py-0.5 text-right text-[11px] font-extrabold text-amber-800">
                    Not set, set it in chrome://extensions/shortcuts
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] font-semibold leading-relaxed text-slate-500">
            Quick capture saves onto this tab's draft without opening the panel. Change keys at{' '}
            <button type="button" className="font-mono text-violet-700 underline" onClick={copyShortcutsUrl}>
              {SHORTCUTS_URL}
            </button>
            {copied ? ' (copied, paste it in the address bar)' : ' (click to copy)'}.
          </p>
        </section>
        <section className="mt-4" data-testid="sync-section">
          <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <input type="checkbox" data-testid="sync-on" checked={syncOn} onChange={(event) => { setSync(event.currentTarget.checked); void setSyncOn(event.currentTarget.checked) }} />
            Sync settings across my Chrome profiles
          </label>
          <p className="mt-1 text-[11px] font-semibold leading-relaxed text-slate-500">Reports, screenshots, recordings and tracker tokens are never synced. Only templates, banner rules and these settings are.</p>
          {syncError && <p role="alert" data-testid="sync-error" className="mt-1 text-[11px] font-bold text-rose-600">{syncError}</p>}
        </section>
        <button type="button" className="mt-4 w-full rounded-2xl bg-slate-100 px-3 py-2 text-sm font-extrabold text-slate-700" onClick={onClearCaptured}>
          Clear logs and steps
        </button>
      </div>
    </div>
  )
}
