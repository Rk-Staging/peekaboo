import { environmentDetails, formatStamp, networkOutcome, numberedSteps, severityLabel } from './format'
import { DEFAULT_BODY, fieldValues, renderTemplate } from './template'
import type { ReportInput } from './types'

/** The `{{placeholder}}` values for a report. Also used by the HTML export. */
export function templateValues(input: ReportInput): Record<string, string> {
  const environment = input.environment
  const browserLine = environment ? `${environment.browser} · ${environment.platform}` : 'Unknown browser'
  const viewport = environment ? `${environment.viewport.width}×${environment.viewport.height}` : 'Unknown'

  const consoleLines = input.console.length
    ? input.console
        .slice(0, 100)
        .map((entry) => `- **${entry.level}** — ${entry.message}`)
        .join('\n')
    : '_No console messages captured._'
  const consoleMore = input.console.length > 100 ? `\n- _${input.console.length - 100} older messages omitted._` : ''

  const networkLines = input.network.length
    ? input.network
        .slice(0, 100)
        .map((entry) => {
          const status = entry.status ? String(entry.status) : networkOutcome(entry)
          const flag = entry.failed ? ' failed' : entry.reason === 'abort' ? ' (cancelled by the page)' : ''
          return `- \`${entry.method}\` ${entry.url} → **${status}** (${entry.duration} ms)${flag}`
        })
        .join('\n')
    : '_No network requests captured._'
  const networkMore = input.network.length > 100 ? `\n- _${input.network.length - 100} older requests omitted._` : ''

  const section = (body: string) => body.trim() || '_None._'
  return {
    title: input.title.trim() || 'Untitled bug',
    severity: severityLabel(input.severity),
    url: input.url || 'Unknown',
    when: formatStamp(input.createdAt),
    browser: browserLine,
    viewport,
    env: environmentDetails(environment)
      .map((row) => `- **${row.label}:** ${row.value}`)
      .join('\n'),
    envLabel: environment?.environmentLabel?.name ?? '',
    steps: section(numberedSteps(input.steps) || '_No steps recorded yet._'),
    expected: section(input.expected.trim() || '_Not specified._'),
    actual: section(input.actual.trim() || '_Not specified._'),
    console: section(consoleLines + consoleMore),
    network: section(networkLines + networkMore),
    attachments: input.attachmentNames.length ? input.attachmentNames.map((name) => `- ${name}`).join('\n') : '_None._',
    ...(input.template ? fieldValues(input.template, input.customFields ?? {}) : {}),
  }
}

/** The report as Markdown. Without a template this is the built-in default, the same sections as V1. */
export function buildMarkdown(input: ReportInput): string {
  return renderTemplate(input.template?.body ?? DEFAULT_BODY, templateValues(input), 'export')
}
