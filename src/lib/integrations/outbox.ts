import { deleteOutbox, listOutbox, putOutbox, type OutboxRow } from '../db'
import { sendReport, type SendOptions } from './send'
import { IntegrationError, type CreatedIssue } from './types'

/** Never retried on its own: a 401 / 403 / 404 / 400 waits for the user's Retry. */
export const NEEDS_USER = Number.MAX_SAFE_INTEGER
const BACKOFF_MS = [30_000, 120_000, 600_000, 1_800_000]

export function nextAttempt(attempt: number, error: unknown, now = Date.now()): number {
  if (!(error instanceof IntegrationError) || !error.retryable) return NEEDS_USER
  return now + Math.max(error.retryAfterMs, BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)])
}

export async function enqueue(connectionId: string, provider: string, reportId: string, options: SendOptions, error: unknown): Promise<OutboxRow> {
  const row: OutboxRow = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    provider,
    connectionId,
    reportId,
    attempt: 1,
    nextAttemptAt: nextAttempt(0, error),
    lastError: error instanceof Error ? error.message : 'Could not send',
    includeImages: options.includeImages,
    includeVideo: options.includeVideo,
  }
  await putOutbox(row)
  return row
}

export { listOutbox }

export function discard(id: string): Promise<void> {
  return deleteOutbox(id)
}

export type FlushResult = { sent: { row: OutboxRow; issue: CreatedIssue }[]; failed: OutboxRow[] }

/**
 * Sends what is due. `force` (the Retry button) also sends rows that wait for the user.
 * Web Locks keep the panel and the service worker from sending the same row twice.
 */
export async function flush(options: { force?: string[]; now?: number } = {}): Promise<FlushResult> {
  const run = async (): Promise<FlushResult> => {
    const now = options.now ?? Date.now()
    const result: FlushResult = { sent: [], failed: [] }
    for (const row of await listOutbox()) {
      if (row.nextAttemptAt > now && !options.force?.includes(row.id)) continue
      try {
        const issue = await sendReport(row.connectionId, row.reportId, { includeImages: row.includeImages !== false, includeVideo: row.includeVideo === true })
        await deleteOutbox(row.id)
        result.sent.push({ row, issue })
      } catch (error) {
        const next: OutboxRow = {
          ...row,
          attempt: row.attempt + 1,
          nextAttemptAt: nextAttempt(row.attempt, error, now),
          lastError: error instanceof Error ? error.message : 'Could not send',
        }
        await putOutbox(next)
        result.failed.push(next)
      }
    }
    return result
  }
  const locks = (globalThis.navigator as Navigator | undefined)?.locks
  return locks ? locks.request('peekaboo-outbox', run) : run()
}
