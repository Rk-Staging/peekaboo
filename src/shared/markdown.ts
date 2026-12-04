import { environmentDetails, formatStamp, networkOutcome, numberedSteps, severityLabel } from './format'
import type { ReportInput } from './types'

function section(title: string, body: string): string {
  return `## ${title}\n${body.trim() || '_None._'}`
}

export function buildMarkdown(input: ReportInput): string {
  const environment = input.environment
  const browserLine = environment
    ? `${environment.browser} · ${environment.platform}`
    : 'Unknown browser'
  const viewport = environment
    ? `${environment.viewport.width}×${environment.viewport.height}`
    : 'Unknown'

  const consoleLines = input.console.length
    ? input.console
        .slice(0, 100)
        .map((entry) => `- **${entry.level}** — ${entry.message}`)
        .join('\n')
    : '_No console messages captured._'
  const consoleMore =
    input.console.length > 100 ? `\n- _${input.console.length - 100} older messages omitted._` : ''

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
  const networkMore =
    input.network.length > 100 ? `\n- _${input.network.length - 100} older requests omitted._` : ''

  const attachmentLines = input.attachmentNames.length
    ? input.attachmentNames.map((name) => `- ${name}`).join('\n')
    : '_None._'

  const steps = numberedSteps(input.steps)

  return [
    `# ${input.title.trim() || 'Untitled bug'}`,
    '',
    `- **Severity:** ${severityLabel(input.severity)}`,
    `- **URL:** ${input.url || 'Unknown'}`,
    `- **When:** ${formatStamp(input.createdAt)}`,
    `- **Browser:** ${browserLine}`,
    `- **Viewport:** ${viewport}`,
    ...environmentDetails(environment).map((row) => `- **${row.label}:** ${row.value}`),
    '',
    section('Steps to reproduce', steps || '_No steps recorded yet._'),
    '',
    section('Expected', input.expected.trim() || '_Not specified._'),
    '',
    section('Actual', input.actual.trim() || '_Not specified._'),
    '',
    section('Console', consoleLines + consoleMore),
    '',
    section('Network', networkLines + networkMore),
    '',
    section('Attachments', attachmentLines),
    '',
    '_Captured locally with Peekaboo. This report was not uploaded._',
    '',
  ].join('\n')
}
