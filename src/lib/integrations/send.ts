import { buildMarkdown } from '../../shared/markdown'
import { getMedia, getReport } from '../db'
import { inputFromReport } from '../report-input'
import { loadStore } from '../templates'
import { azureDevOps } from './azure-devops'
import { getConnection } from './connections'
import { github } from './github'
import { jira } from './jira'
import { linear } from './linear'
import { trello } from './trello'
import { IntegrationError, type CreatedIssue, type IssueFile, type Progress, type Provider, type ProviderClient } from './types'

export const PROVIDERS: Record<Provider, ProviderClient> = { github, jira, trello, azure: azureDevOps, linear }

export type SendOptions = { includeImages: boolean; includeVideo: boolean }

/**
 * Sends one saved report to one connection. Everything is read again from IndexedDB and local storage,
 * so the outbox can call this later (also from the service worker) with only two ids.
 */
export async function sendReport(connectionId: string, reportId: string, options: SendOptions, progress: Progress = () => undefined): Promise<CreatedIssue> {
  const connection = await getConnection(connectionId)
  if (!connection) throw new IntegrationError('notfound', 'That tracker is no longer connected.')
  const report = await getReport(reportId)
  if (!report) throw new IntegrationError('notfound', 'That report was deleted.')
  const input = inputFromReport(report, await loadStore())
  const files: IssueFile[] = []
  for (const attachment of report.attachments) {
    const isVideo = attachment.mime.startsWith('video/')
    if (isVideo ? !options.includeVideo : !options.includeImages) continue
    const media = await getMedia(attachment.id)
    if (media) files.push({ name: attachment.name, mime: media.mime, blob: media.blob })
  }
  return PROVIDERS[connection.provider].create(
    connection,
    {
      title: input.title,
      markdown: buildMarkdown(input),
      severity: input.severity,
      files,
      html: async () => (await import('../html-report')).buildHtml(input, files),
    },
    progress,
  )
}
