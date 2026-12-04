import { useEffect, useState } from 'preact/hooks'
import { listConnections } from '../lib/integrations/connections'
import { enqueue } from '../lib/integrations/outbox'
import { sendReport } from '../lib/integrations/send'
import { IntegrationError, type Connection, type CreatedIssue } from '../lib/integrations/types'
import { PROVIDER_FORMS } from './integrations-panel'

const small = 'rounded-xl bg-slate-100 px-2 py-1 text-[11px] font-extrabold text-slate-700 disabled:opacity-40'

/** "Send to…" for one saved report. Nothing is sent until the user presses Create. */
export function SendPanel({ reportId, onToast }: { reportId: string; onToast: (text: string) => void }) {
  const [connections, setConnections] = useState<Connection[]>([])
  const [connectionId, setConnectionId] = useState('')
  const [includeImages, setIncludeImages] = useState(true)
  const [includeVideo, setIncludeVideo] = useState(false)
  const [progress, setProgress] = useState('')
  const [created, setCreated] = useState<CreatedIssue | null>(null)
  const [failure, setFailure] = useState<IntegrationError | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void listConnections().then((items) => {
      setConnections(items)
      setConnectionId(items[0]?.id ?? '')
    })
  }, [])

  if (!connections.length) {
    return <p className="px-1 text-center text-[11px] font-semibold text-slate-400">Connect GitHub, Jira, Trello, Azure DevOps or Linear in Settings to send reports there.</p>
  }

  const options = { includeImages, includeVideo }

  async function create() {
    setBusy(true)
    setCreated(null)
    setFailure(null)
    try {
      setCreated(await sendReport(connectionId, reportId, options, setProgress))
      setProgress('')
    } catch (error) {
      setProgress('')
      setFailure(error instanceof IntegrationError ? error : new IntegrationError('invalid', error instanceof Error ? error.message : 'Could not send.'))
    } finally {
      setBusy(false)
    }
  }

  async function queue() {
    const connection = connections.find((item) => item.id === connectionId)
    if (!connection || !failure) return
    await enqueue(connection.id, connection.provider, reportId, options, failure)
    setFailure(null)
    onToast('Queued. Peekaboo will try again, or press Retry under Settings, Connections.')
  }

  return (
    <section className="space-y-2 rounded-[24px] bg-white p-3 shadow-sm" data-testid="send-panel">
      <h3 className="text-sm font-extrabold">Send to…</h3>
      <select
        data-testid="send-target"
        aria-label="Tracker"
        className="w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
        value={connectionId}
        onChange={(event) => setConnectionId(event.currentTarget.value)}
      >
        {connections.map((connection) => (
          <option key={connection.id} value={connection.id}>
            {PROVIDER_FORMS[connection.provider].name}: {Object.values(connection.destination).filter(Boolean)[0] ?? connection.displayName}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
        <input type="checkbox" data-testid="send-images" checked={includeImages} onChange={(event) => setIncludeImages(event.currentTarget.checked)} />
        Attach screenshots
      </label>
      <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
        <input type="checkbox" data-testid="send-video" checked={includeVideo} onChange={(event) => setIncludeVideo(event.currentTarget.checked)} />
        Attach the recording (can be large)
      </label>
      <button type="button" data-testid="send-create" className="w-full rounded-2xl bg-violet-600 px-4 py-2 text-sm font-extrabold text-white disabled:opacity-60" disabled={busy || !connectionId} onClick={() => void create()}>
        {busy ? 'Sending…' : 'Create'}
      </button>
      {progress && (
        <p role="status" className="text-xs font-bold text-slate-600">
          {progress}
        </p>
      )}
      {created && (
        <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800" data-testid="send-result">
          Created {created.key}.{' '}
          <a href={created.url} target="_blank" rel="noreferrer noopener" className="underline" data-testid="send-link">
            Open
          </a>{' '}
          <button type="button" className={small} onClick={() => void navigator.clipboard.writeText(created.url).then(() => onToast('Link copied'))}>
            Copy link
          </button>
          {created.note && <span className="mt-1 block text-amber-700">{created.note}</span>}
        </div>
      )}
      {failure && (
        <div role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700" data-testid="send-error">
          {failure.message}
          {failure.retryable && (
            <button type="button" data-testid="send-queue" className={`${small} ml-2`} onClick={() => void queue()}>
              Queue and retry
            </button>
          )}
        </div>
      )}
    </section>
  )
}
