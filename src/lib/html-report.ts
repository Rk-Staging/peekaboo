import { environmentDetails, formatStamp, networkOutcome, severityLabel } from '../shared/format'
import type { ReportInput } from '../shared/types'

/** Videos larger than this are not inlined; the page tells the reader to use the ZIP. */
export const MAX_INLINE_VIDEO = 8 * 1024 * 1024

export type HtmlFile = { name: string; mime: string; blob: Blob }

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string)
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read a file'))
    reader.readAsDataURL(blob)
  })
}

const STYLE = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:#f6f4fb;color:#241b38;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{background:linear-gradient(115deg,#6d4dff 0%,#b44bff 42%,#ff5b8a 72%,#ff8a3d 100%);color:#fff;padding:20px 24px}
header p{margin:0;font-size:12px;letter-spacing:.18em;text-transform:uppercase;opacity:.85}
header h1{margin:4px 0 0;font-size:26px;line-height:1.2}
main{max-width:920px;margin:0 auto;padding:20px 16px 40px}
section{background:#fff;border-radius:18px;padding:16px 18px;margin:14px 0;box-shadow:0 1px 3px rgba(36,27,56,.08)}
h2{margin:0 0 8px;font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:#7a6f92}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:0}
dt{font-weight:700;color:#7a6f92}dd{margin:0;word-break:break-word}
pre{white-space:pre-wrap;word-break:break-word;margin:0;font:inherit}
ol{margin:0;padding-left:22px}
.log{font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;margin:0;padding:0;list-style:none}
.log li{padding:3px 0;border-top:1px solid #f0edf7;word-break:break-word}
.badge{display:inline-block;min-width:44px;text-align:center;border-radius:8px;padding:0 6px;color:#fff;font-weight:700;margin-right:6px}
.ok{background:#1a8c33}.bad{background:#cc1a1a}.grey{background:#80808c}.err{color:#cc1a1a}.warn{color:#d97300}
.sev{display:inline-block;border-radius:999px;padding:1px 10px;color:#fff;font-weight:700}
.low{background:#10b981}.medium{background:#f97316}.high{background:#f43f5e}.critical{background:#b91c1c}
img,video{max-width:100%;border-radius:12px;border:1px solid #ece8f5;margin:6px 0}
.note{color:#7a6f92;font-style:italic}
footer{text-align:center;color:#7a6f92;font-size:12px;padding:10px}
`

/**
 * One self-contained HTML file. No external resources, no scripts. Every dynamic value is escaped.
 * Images and short videos are inlined as data: URLs.
 */
export async function buildHtml(input: ReportInput, files: HtmlFile[]): Promise<string> {
  const e = escapeHtml
  const env = input.environment
  const rows: [string, string][] = [
    ['Severity', severityLabel(input.severity)],
    ['URL', input.url || 'Unknown'],
    ['When', formatStamp(input.createdAt)],
    ['Browser', env ? `${env.browser} · ${env.platform}` : 'Unknown browser'],
    ['Viewport', env ? `${env.viewport.width}×${env.viewport.height}` : 'Unknown'],
    ...environmentDetails(env).map((row): [string, string] => [row.label, row.value]),
  ]
  const fields = (input.template?.fields ?? []).map((field): [string, string] => [
    field.label,
    (input.customFields?.[field.id] ?? field.default ?? '').trim() || '-',
  ])
  const steps = input.steps
    .split('\n')
    .map((line) => line.trim().replace(/^\d+[.)]\s*/, ''))
    .filter(Boolean)

  const consoleRows = input.console
    .slice(0, 200)
    .map((entry) => {
      const cls = entry.level === 'error' || entry.level === 'rejection' ? 'err' : entry.level === 'warn' ? 'warn' : ''
      return `<li><span class="${cls}"><b>${e(entry.level)}</b></span> ${e(entry.message)}</li>`
    })
    .join('')
  const networkRows = input.network
    .slice(0, 200)
    .map((entry) => {
      const outcome = entry.status ? String(entry.status) : networkOutcome(entry)
      const cls = entry.failed ? 'bad' : entry.reason === 'abort' || !entry.status ? 'grey' : entry.status < 400 ? 'ok' : 'bad'
      return `<li><span class="badge ${cls}">${e(outcome)}</span><b>${e(entry.method)}</b> ${e(entry.url)} (${entry.duration} ms)</li>`
    })
    .join('')

  const media: string[] = []
  for (const file of files) {
    if (file.mime.startsWith('image/')) {
      media.push(`<figure><figcaption>${e(file.name)}</figcaption><img alt="${e(file.name)}" src="${await toDataUrl(file.blob)}"></figure>`)
    } else if (file.mime.startsWith('video/')) {
      media.push(
        file.blob.size <= MAX_INLINE_VIDEO
          ? `<figure><figcaption>${e(file.name)}</figcaption><video controls src="${await toDataUrl(file.blob)}"></video></figure>`
          : `<p class="note">${e(file.name)}: the screen recording was too large to inline. Use the ZIP export.</p>`,
      )
    }
  }

  const list = (pairs: [string, string][]) => `<dl>${pairs.map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('')}</dl>`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(input.title.trim() || 'Untitled bug')}</title>
<style>${STYLE}</style>
</head>
<body>
<header><p>Peekaboo bug report</p><h1>${e(input.title.trim() || 'Untitled bug')}</h1></header>
<main>
<section><h2>Details</h2>${list(rows)}</section>
${fields.length ? `<section><h2>Fields</h2>${list(fields)}</section>` : ''}
<section><h2>Steps to reproduce</h2>${steps.length ? `<ol>${steps.map((s) => `<li>${e(s)}</li>`).join('')}</ol>` : '<p class="note">No steps recorded.</p>'}</section>
<section><h2>Expected</h2><pre>${e(input.expected.trim() || 'Not specified.')}</pre></section>
<section><h2>Actual</h2><pre>${e(input.actual.trim() || 'Not specified.')}</pre></section>
<section><h2>Console</h2>${consoleRows ? `<ul class="log">${consoleRows}</ul>` : '<p class="note">No console messages captured.</p>'}</section>
<section><h2>Network</h2>${networkRows ? `<ul class="log">${networkRows}</ul>` : '<p class="note">No network requests captured.</p>'}</section>
<section><h2>Attachments</h2>${media.length ? media.join('') : '<p class="note">None.</p>'}</section>
</main>
<footer>Captured locally with Peekaboo. This file was not uploaded.</footer>
</body>
</html>
`
}
