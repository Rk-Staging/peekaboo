import { zipSync, strToU8 } from 'fflate'
import type { ConsoleEntry, EnvironmentInfo, NetworkEntry, ReportInput } from '../shared/types'
import { buildMarkdown } from '../shared/markdown'

export type ZipFile = {
  name: string
  data: Uint8Array
}

export function buildReportZip(
  input: ReportInput,
  files: ZipFile[],
  details: {
    console: ConsoleEntry[]
    network: NetworkEntry[]
    environment: EnvironmentInfo | null
  },
): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    'report.md': strToU8(buildMarkdown(input)),
    'report.json': strToU8(
      JSON.stringify(
        {
          peekaboo: '2.2.1',
          title: input.title,
          severity: input.severity,
          steps: input.steps,
          expected: input.expected,
          actual: input.actual,
          url: input.url,
          createdAt: new Date(input.createdAt).toISOString(),
          attachments: input.attachmentNames,
        },
        null,
        2,
      ),
    ),
    'console.json': strToU8(JSON.stringify(details.console, null, 2)),
    'network.json': strToU8(JSON.stringify(details.network, null, 2)),
    'environment.json': strToU8(JSON.stringify(details.environment, null, 2)),
  }
  for (const file of files) {
    entries[`attachments/${file.name}`] = file.data
  }
  return zipSync(entries, { level: 6 })
}
