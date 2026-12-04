import { matchBanner, matchPattern } from '../lib/banner'
import type { BannerRule } from '../shared/types'

type Props = {
  rules: BannerRule[]
  onChange: (rules: BannerRule[]) => void
  /** URL of the tab Peekaboo is looking at, for the Test control. */
  tabUrl: string
}

const PRESETS: { name: string; color: string }[] = [
  { name: 'Production', color: '#dc2626' },
  { name: 'Staging', color: '#f59e0b' },
  { name: 'Dev', color: '#16a34a' },
  { name: 'QA', color: '#2563eb' },
]

const input = 'w-full rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold'
const small = 'rounded-xl bg-slate-100 px-2 py-1 text-[11px] font-extrabold text-slate-700 disabled:opacity-40'

export function BannersPanel({ rules, onChange, tabUrl }: Props) {
  const current = matchBanner(rules, tabUrl)

  function patch(index: number, change: Partial<BannerRule>) {
    onChange(rules.map((rule, i) => (i === index ? { ...rule, ...change } : rule)))
  }

  function move(index: number, by: -1 | 1) {
    const next = [...rules]
    const to = index + by
    if (to < 0 || to >= next.length) return
    ;[next[index], next[to]] = [next[to], next[index]]
    onChange(next)
  }

  return (
    <section className="mt-4" data-testid="banners-panel">
      <h3 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Environment banners</h3>
      <p className="mt-1 text-[11px] font-semibold leading-relaxed text-slate-500">
        A colored ribbon on pages whose address matches a rule, so you never file against the wrong environment. The first enabled match wins. The ribbon stays visible in screenshots on purpose. Use <span className="font-mono">*</span> as a wildcard, for example <span className="font-mono">*.shop.com</span> or <span className="font-mono">staging.shop.com/*</span>.
      </p>
      <p data-testid="banner-this-tab" className="mt-1 text-[11px] font-extrabold text-slate-700">
        This tab: {current ? current.name : 'no banner'}
      </p>
      {rules.map((rule, index) => {
        const matches = matchPattern(rule.pattern, tabUrl)
        return (
          <div key={rule.id} className="mt-2 space-y-1 rounded-xl border border-slate-200 p-2" data-testid="banner-rule">
            <div className="grid grid-cols-[1fr_auto] gap-1">
              <input className={input} aria-label="Banner name" data-testid="banner-name" value={rule.name} maxLength={40} onInput={(event) => patch(index, { name: event.currentTarget.value })} />
              <input type="color" aria-label="Banner color" data-testid="banner-color" className="h-8 w-10 rounded-lg border border-slate-200" value={rule.color} onInput={(event) => patch(index, { color: event.currentTarget.value })} />
            </div>
            <input className={input} aria-label="Banner pattern" data-testid="banner-pattern" placeholder="e.g. staging.shop.com/*" value={rule.pattern} maxLength={200} onInput={(event) => patch(index, { pattern: event.currentTarget.value })} />
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="flex items-center gap-1 text-xs font-bold text-slate-600">
                <input type="checkbox" data-testid="banner-enabled" checked={rule.enabled} onChange={(event) => patch(index, { enabled: event.currentTarget.checked })} />
                On
              </label>
              <span data-testid="banner-test" className={`text-[11px] font-extrabold ${matches ? 'text-emerald-700' : 'text-slate-400'}`}>
                {matches ? 'Matches this tab' : 'No match for this tab'}
              </span>
              <button type="button" className={small} onClick={() => move(index, -1)} aria-label="Move rule up">
                Up
              </button>
              <button type="button" className={small} onClick={() => move(index, 1)} aria-label="Move rule down">
                Down
              </button>
              <button type="button" className={small} onClick={() => onChange(rules.filter((_, i) => i !== index))}>
                Delete
              </button>
            </div>
          </div>
        )
      })}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            data-testid={`banner-add-${preset.name.toLowerCase()}`}
            className={small}
            onClick={() => onChange([...rules, { id: crypto.randomUUID(), name: preset.name, color: preset.color, pattern: '', enabled: true }])}
          >
            Add {preset.name}
          </button>
        ))}
      </div>
    </section>
  )
}
