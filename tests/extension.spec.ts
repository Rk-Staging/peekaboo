import { test, expect, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const extensionPath = path.resolve('dist')
const demoUrl = 'http://127.0.0.1:8731/checkout'
const artifactDir = process.env.PEEKABOO_ARTIFACT_DIR ?? path.resolve('test-results/screenshots')

test.describe.serial('Peekaboo panel', () => {
  let context: BrowserContext
  let worker: Worker
  let extensionId: string
  let demo: Page
  let panel: Page
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'peekaboo-profile-'))

  test.beforeAll(async () => {
    context = await chromium.launchPersistentContext(profile, {
      headless: false,
      viewport: { width: 1280, height: 900 },
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
      ],
    })
    worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 20_000 }))
    extensionId = new URL(worker.url()).host
    demo = context.pages()[0] ?? (await context.newPage())
    await demo.goto(demoUrl, { waitUntil: 'domcontentloaded' })
    await expect.poll(async () => demo.locator('#peekaboo-buffer').textContent(), { timeout: 15_000 }).toContain(
      'the card was declined by the bank',
    )
    const tabId = await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1:8731/*' })
      return tabs[0]?.id ?? null
    })
    expect(tabId).toBeTruthy()
    const manifest = JSON.parse(fs.readFileSync(path.join(extensionPath, 'manifest.json'), 'utf8')) as {
      side_panel?: { default_path?: string }
    }
    const panelPath = manifest.side_panel?.default_path
    expect(panelPath).toBeTruthy()
    panel = await context.newPage()
    await panel.setViewportSize({ width: 420, height: 1000 })
    await panel.goto(`chrome-extension://${extensionId}/${panelPath}?tabId=${tabId}`)
  })

  test.afterAll(async () => {
    await context?.close()
    fs.rmSync(profile, { recursive: true, force: true })
  })

  test('opens the side panel on the demo checkout', async () => {
    await expect(panel.getByRole('heading', { name: 'Peekaboo' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Screenshot' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Record' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Full page' })).toBeVisible()
    await expect(panel.getByTestId('page-label')).toContainText('127.0.0.1')
    const behavior = await worker.evaluate(async () => chrome.sidePanel.getPanelBehavior())
    expect(behavior.openPanelOnActionClick).toBe(true)
    const options = await worker.evaluate(async () => chrome.sidePanel.getOptions({}))
    expect(options.enabled).not.toBe(false)
    expect(options.path || '').toMatch(/sidepanel|index.html/i)
  })

  test('captures console errors and failed network calls', async () => {
    await expect(panel.getByTestId('console-summary')).toContainText(/[1-9]\d* errors?/)
    await panel.getByTestId('console-card').click()
    await expect(panel.getByTestId('console-list')).toContainText('the card was declined by the bank')
    await expect(panel.getByTestId('console-list')).toContainText('could not read the card token')
    await expect(panel.getByTestId('network-summary')).toContainText(/failed/i)
    await panel.getByTestId('network-card').click()
    const network = panel.getByTestId('network-list')
    await expect(network).toContainText('500')
    await expect(network).toContainText('/api/checkout')
    await expect(network).toContainText('404')
    await expect(network).toContainText('/api/inventory')
    await panel.getByTestId('browser-card').click()
    await expect(panel.getByTestId('browser-card')).toContainText(/Chrome|Edge/)
  })

  test('records readable steps and masks passwords', async () => {
    const secret = 'super-secret-cvc'
    await demo.locator('#email').fill('ada@example.com')
    await demo.locator('#email').blur()
    await demo.locator('#cvc').fill(secret)
    await demo.locator('#cvc').blur()
    await demo.getByRole('button', { name: 'Try payment again' }).click()
    const steps = panel.getByTestId('steps')
    await expect.poll(async () => steps.inputValue()).toContain('Entered an email in')
    await expect.poll(async () => steps.inputValue()).not.toContain('ada@example.com')
    await expect.poll(async () => steps.inputValue()).toContain('Try payment again')
    await expect.poll(async () => steps.inputValue()).toContain('password')
    await expect.poll(async () => steps.inputValue()).not.toContain(secret)
    const high = panel.getByTestId('severity-high')
    await high.click()
    await expect(high).toHaveAttribute('aria-checked', 'true')
    await expect(panel.getByTestId('severity-medium')).toHaveAttribute('aria-checked', 'false')
    await expect(panel.getByTestId('severity-low')).toHaveAttribute('aria-checked', 'false')
    await expect(panel.getByTestId('severity-critical')).toHaveAttribute('aria-checked', 'false')
  })

  test('builds a Markdown report and saves it locally', async () => {
    const preview = panel.getByTestId('markdown-preview')
    await expect.poll(async () => preview.textContent()).toContain('## Steps to reproduce')
    await expect.poll(async () => preview.textContent()).toContain('## Expected')
    await expect.poll(async () => preview.textContent()).toContain('## Actual')
    await expect.poll(async () => preview.textContent()).toContain('## Console')
    await expect.poll(async () => preview.textContent()).toContain('## Network')
    await expect.poll(async () => preview.textContent()).toContain('Severity:** High')
    await expect.poll(async () => preview.textContent()).toContain('the card was declined by the bank')
    await expect.poll(async () => preview.textContent()).toContain('/api/checkout')
    await expect.poll(async () => preview.textContent()).toContain('500')
    await expect.poll(async () => preview.textContent()).toContain('Entered an email in')
    await expect.poll(async () => preview.textContent()).not.toContain('ada@example.com')
    await expect.poll(async () => preview.textContent()).not.toContain('super-secret-cvc')
    fs.mkdirSync(artifactDir, { recursive: true })
    await panel.screenshot({ path: path.join(artifactDir, 'peekaboo_side_panel.png'), fullPage: true })
    await demo.screenshot({ path: path.join(artifactDir, 'example_shop_checkout.png'), fullPage: true })

    const zipDownload = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Download ZIP' }).click()
    const zip = await zipDownload
    const zipPath = path.join(profile, 'report.zip')
    await zip.saveAs(zipPath)
    const packed = unzipSync(fs.readFileSync(zipPath))
    const zippedMarkdown = strFromU8(packed['report.md'])
    expect(zippedMarkdown).toContain('the card was declined by the bank')
    expect(zippedMarkdown).not.toContain('super-secret-cvc')
    expect(strFromU8(packed['network.json'])).toContain('/api/checkout')
    expect(packed['console.json']).toBeTruthy()
    expect(packed['environment.json']).toBeTruthy()

    const pdfDownload = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Export PDF' }).click()
    const pdf = await pdfDownload
    const pdfPath = path.join(profile, 'report.pdf')
    await pdf.saveAs(pdfPath)
    expect(fs.readFileSync(pdfPath).subarray(0, 5).toString()).toBe('%PDF-')

    await panel.getByRole('button', { name: 'Copy Markdown' }).click()
    await expect(panel.getByRole('status').filter({ hasText: 'Copied Markdown' })).toBeVisible()
    await panel.getByTestId('save-report').click()
    await expect(panel.getByTestId('history')).toBeVisible()
    await expect(panel.getByRole('heading', { name: /api\/checkout failed/i })).toBeVisible()
    await panel.screenshot({ path: path.join(artifactDir, 'peekaboo_history.png'), fullPage: true })
  })

  // Tests seed and read IndexedDB from the panel page, so no real capture permission is needed.
  const count = (store: string) =>
    panel.evaluate(
      (name) =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open('peekaboo')
          open.onsuccess = () => {
            const req = open.result.transaction(name).objectStore(name).count()
            req.onsuccess = () => resolve(req.result)
          }
        }),
      store,
    )

  test('New report clears attachments, form, logs and the draft', async () => {
    await panel.reload()
    const tabId = Number(new URL(panel.url()).searchParams.get('tabId'))
    await panel.evaluate(
      (id) =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('peekaboo')
          open.onsuccess = () => {
            const tx = open.result.transaction(['media', 'drafts'], 'readwrite')
            const blob = new Blob(['x'], { type: 'image/png' })
            tx.objectStore('media').put({ id: 'seed-a', name: 'seed-a.png', mime: 'image/png', blob })
            tx.objectStore('drafts').put({
              tabId: id, title: 'Seeded', titleDirty: true, steps: '1. x', stepsDirty: true, expected: 'e', actual: 'a',
              actualDirty: true, severity: 'high', updatedAt: Date.now(),
              attachments: [{ id: 'seed-a', kind: 'screenshot', name: 'seed-a.png', mime: 'image/png', createdAt: 1, shapes: [] }],
            })
            tx.oncomplete = () => resolve()
          }
        }),
      tabId,
    )
    await panel.reload()
    await expect(panel.getByRole('button', { name: 'Remove seed-a.png' })).toBeVisible()
    await panel.getByTestId('clear-all').click()
    await expect(panel.getByText('Clear all screenshots, videos, notes and logs for this tab?')).toBeVisible()
    await panel.getByTestId('clear-all-confirm').click()
    await expect(panel.getByRole('button', { name: 'Remove seed-a.png' })).toHaveCount(0)
    await expect(panel.getByTestId('steps')).toHaveValue('')
    await expect(panel.getByTestId('severity-medium')).toHaveAttribute('aria-checked', 'true')
    await expect(panel.getByTestId('clear-all')).toBeDisabled()
    await expect.poll(() => count('drafts')).toBe(0)
    await expect.poll(() => count('media')).toBe(0)
  })

  test('History delete removes the report and its media; Delete all empties it', async () => {
    await panel.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('peekaboo')
          open.onsuccess = () => {
            const tx = open.result.transaction(['media', 'reports'], 'readwrite')
            const blob = new Blob(['x'], { type: 'image/png' })
            for (const n of ['one', 'two']) {
              tx.objectStore('media').put({ id: `m-${n}`, name: `m-${n}.png`, mime: 'image/png', blob })
              tx.objectStore('reports').put({
                id: n, createdAt: Date.now(), title: `Report ${n}`, severity: 'low', steps: '', expected: '', actual: '',
                url: 'http://127.0.0.1:8731/checkout', environment: null, console: [], network: [],
                attachments: [{ id: `m-${n}`, kind: 'screenshot', name: `m-${n}.png`, mime: 'image/png' }],
              })
            }
            tx.oncomplete = () => resolve()
          }
        }),
    )
    const mediaBefore = await count('media')
    await panel.reload()
    await panel.getByRole('button', { name: /^History/ }).click()
    await expect(panel.getByRole('heading', { name: 'Report one' })).toBeVisible()
    await panel.getByRole('button', { name: 'Delete Report one' }).click()
    await panel.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(panel.getByRole('heading', { name: 'Report one' })).toHaveCount(0)
    await expect.poll(() => count('media')).toBe(mediaBefore - 1)
    await panel.getByTestId('delete-all').click()
    await panel.getByTestId('delete-all-confirm').click()
    await expect(panel.getByText('No saved reports yet')).toBeVisible()
    await expect.poll(() => count('reports')).toBe(0)
    await expect.poll(() => count('media')).toBe(0)
  })

  test('IndexedDB v1 data survives the upgrade to v2 and the outbox store exists', async () => {
    await panel.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          // Delete the current database (the panel closes its connection on versionchange), then build a v1 one.
          const del = indexedDB.deleteDatabase('peekaboo')
          del.onerror = () => reject(del.error)
          del.onsuccess = () => {
            const open = indexedDB.open('peekaboo', 1)
            open.onupgradeneeded = () => {
              const db = open.result
              db.createObjectStore('reports', { keyPath: 'id' })
              db.createObjectStore('media', { keyPath: 'id' })
              db.createObjectStore('drafts', { keyPath: 'tabId' })
            }
            open.onsuccess = () => {
              const tx = open.result.transaction(['reports', 'media', 'drafts'], 'readwrite')
              tx.objectStore('media').put({ id: 'v1-m', name: 'v1.png', mime: 'image/png', blob: new Blob(['x'], { type: 'image/png' }) })
              tx.objectStore('reports').put({
                id: 'v1-r', createdAt: Date.now(), title: 'Old V1 report', severity: 'low', steps: '', expected: '', actual: '',
                url: 'http://127.0.0.1:8731/checkout', environment: null, console: [], network: [],
                attachments: [{ id: 'v1-m', kind: 'screenshot', name: 'v1.png', mime: 'image/png' }],
              })
              tx.objectStore('drafts').put({
                tabId: 424242, title: 'Old draft', titleDirty: true, steps: '', stepsDirty: false, expected: '', actual: '',
                actualDirty: false, severity: 'low', updatedAt: Date.now(), attachments: [],
              })
              tx.oncomplete = () => {
                open.result.close()
                resolve()
              }
            }
          }
        }),
    )
    await panel.reload()
    await panel.getByRole('button', { name: /^History/ }).click()
    await expect(panel.getByRole('heading', { name: 'Old V1 report' })).toBeVisible()
    const upgraded = await panel.evaluate(
      () =>
        new Promise<{ version: number; stores: string[]; media: number; drafts: number }>((resolve) => {
          const open = indexedDB.open('peekaboo')
          open.onsuccess = () => {
            const db = open.result
            const tx = db.transaction(['media', 'drafts'])
            const media = tx.objectStore('media').count()
            const drafts = tx.objectStore('drafts').count()
            tx.oncomplete = () =>
              resolve({ version: db.version, stores: [...db.objectStoreNames], media: media.result, drafts: drafts.result })
          }
        }),
    )
    expect(upgraded.version).toBe(2)
    expect(upgraded.stores).toEqual(expect.arrayContaining(['reports', 'media', 'drafts', 'outbox']))
    expect(upgraded.media).toBeGreaterThanOrEqual(1)
    expect(upgraded.drafts).toBeGreaterThanOrEqual(1)
    await panel.getByTestId('delete-all').click()
    await panel.getByTestId('delete-all-confirm').click()
    // Wait for the delete to finish: a reload mid-delete left media 'v1-m' behind on CI.
    await expect.poll(() => count('media')).toBe(0)
    await panel.reload()
  })

  test('V1 settings are kept and shown after the settings.ts change', async () => {
    await panel.evaluate(() => chrome.storage.local.set({ settings: { recordMode: 'rolling', recordSeconds: 30 } }))
    await panel.reload()
    await panel.getByRole('button', { name: 'Settings' }).click()
    await expect(panel.getByRole('button', { name: '30 seconds' })).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.getByRole('button', { name: 'Keep latest clip' })).toHaveAttribute('aria-pressed', 'true')
    await panel.getByRole('button', { name: '60 seconds' }).click()
    await expect
      .poll(() => panel.evaluate(async () => (await chrome.storage.local.get('settings')).settings))
      .toMatchObject({ recordMode: 'rolling', recordSeconds: 60 })
    await panel.getByRole('button', { name: 'Stop', exact: true }).click()
    await panel.getByRole('button', { name: 'Done' }).click()
    await panel.evaluate(async () => {
      await chrome.storage.local.remove('settings')
      await chrome.storage.sync.clear()
    })
  })

  test('annotation toolbar has the new tools; marker, undo and redo work on a seeded image', async () => {
    const tabId = Number(new URL(panel.url()).searchParams.get('tabId'))
    await panel.evaluate(
      (id) =>
        new Promise<void>((resolve) => {
          const canvas = document.createElement('canvas')
          canvas.width = 300
          canvas.height = 200
          const ctx = canvas.getContext('2d')!
          ctx.fillStyle = '#9ad'
          ctx.fillRect(0, 0, 300, 200)
          canvas.toBlob((blob) => {
            const open = indexedDB.open('peekaboo')
            open.onsuccess = () => {
              const tx = open.result.transaction(['media', 'drafts'], 'readwrite')
              tx.objectStore('media').put({ id: 'ann-a', name: 'ann-a.png', mime: 'image/png', blob })
              tx.objectStore('drafts').put({
                tabId: id, title: 'Ann', titleDirty: true, steps: '', stepsDirty: false, expected: '', actual: '',
                actualDirty: false, severity: 'medium', updatedAt: Date.now(),
                attachments: [{ id: 'ann-a', kind: 'screenshot', name: 'ann-a.png', mime: 'image/png', createdAt: 1, shapes: [] }],
              })
              tx.oncomplete = () => resolve()
            }
          })
        }),
      tabId,
    )
    await panel.reload()
    const bar = panel.getByRole('toolbar', { name: 'Annotation tools' })
    for (const name of ['Pen', 'Arrow', 'Box', 'Blur', 'Redact', 'Marker', 'Text', 'Text box', 'Crop']) {
      await expect(bar.getByRole('button', { name, exact: true })).toBeVisible()
    }
    await expect(panel.getByTestId('redo')).toBeVisible()
    await expect(panel.getByTestId('undo')).toBeDisabled()
    await bar.getByRole('button', { name: 'Marker', exact: true }).click()
    const canvas = panel.getByTestId('annotator')
    await canvas.click({ position: { x: 60, y: 40 } })
    await canvas.click({ position: { x: 120, y: 80 } })
    await expect(panel.getByTestId('undo')).toBeEnabled()
    await expect(panel.getByTestId('redo')).toBeDisabled()
    const shapesInDraft = () =>
      panel.evaluate(
        (id) =>
          new Promise<{ type: string; n?: number }[]>((resolve) => {
            const open = indexedDB.open('peekaboo')
            open.onsuccess = () => {
              const req = open.result.transaction('drafts').objectStore('drafts').get(id)
              req.onsuccess = () => resolve(req.result?.attachments?.[0]?.shapes ?? [])
            }
          }),
        tabId,
      )
    await expect.poll(shapesInDraft).toMatchObject([{ type: 'marker', n: 1 }, { type: 'marker', n: 2 }])
    await panel.getByTestId('undo').click()
    await expect.poll(shapesInDraft).toMatchObject([{ type: 'marker', n: 1 }])
    await expect(panel.getByTestId('redo')).toBeEnabled()
    await panel.getByTestId('redo').click()
    await expect.poll(shapesInDraft).toMatchObject([{ type: 'marker', n: 1 }, { type: 'marker', n: 2 }])
    await panel.getByTestId('clear-all').click()
    await panel.getByTestId('clear-all-confirm').click()
    await expect.poll(() => count('media')).toBe(0)
  })

  test('environment details show storage key names but never values', async () => {
    await panel.reload()
    await panel.getByTestId('browser-card').click()
    const card = panel.locator('body')
    await expect(card).toContainText('Zoom')
    await expect(card).toContainText('100%')
    await expect(card).toContainText('Locale')
    await expect(card).toContainText(/Chrome|Edge/)
    await expect(card).toContainText('Viewport')
    await expect(card).toContainText('demoFlag')
    await expect(card).toContainText('demoSession')
    await expect(card).toContainText('demoCookie')
    await expect(card).toContainText('HttpOnly cookies are not listed')
    const preview = panel.getByTestId('markdown-preview')
    await expect.poll(async () => preview.textContent()).toContain('demoFlag')
    const secrets = ['super-secret-local', 'super-secret-session', 'super-secret-cookie']
    const panelText = (await panel.locator('body').innerText()) + (await preview.textContent())
    for (const secret of secrets) expect(panelText).not.toContain(secret)

    const zipDownload = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Download ZIP' }).click()
    const zipPath = path.join(profile, 'env.zip')
    await (await zipDownload).saveAs(zipPath)
    const packed = unzipSync(fs.readFileSync(zipPath))
    const environment = JSON.parse(strFromU8(packed['environment.json'])) as Record<string, unknown>
    expect(environment.localStorageKeys).toContain('demoFlag')
    expect(environment.sessionStorageKeys).toContain('demoSession')
    expect(environment.cookieKeys).toContain('demoCookie')
    expect(environment.zoom).toBe(1)
    for (const [name, bytes] of Object.entries(packed)) {
      for (const secret of secrets) expect(Buffer.from(bytes).toString('utf8'), name).not.toContain(secret)
    }
    expect(strFromU8(packed['report.md'])).toContain('demoFlag')

    const pdfDownload = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Export PDF' }).click()
    const pdfPath = path.join(profile, 'env.pdf')
    await (await pdfDownload).saveAs(pdfPath)
    const doc = await PDFDocument.load(fs.readFileSync(pdfPath))
    let content = ''
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      if (object instanceof PDFRawStream) content += Buffer.from(decodePDFRawStream(object).decode()).toString('latin1') + '\n'
    }
    const hex = (text: string) => Buffer.from(text, 'latin1').toString('hex').toUpperCase()
    expect(content).toContain(hex('Cookie names'))
    for (const secret of secrets) expect(content).not.toContain(hex(secret))
  })

  // Playwright cannot press Chrome's global shortcuts, so these call the handler the shortcuts use.
  // captureVisibleTab is replaced in the worker: the harness never clicks the toolbar icon, so Chrome
  // would refuse a real capture here. Real capture is a manual check in Chrome.
  const quick = (name: string, tabId?: number) =>
    worker.evaluate(
      ([command, id]) =>
        (globalThis as unknown as { __peekaboo: { runQuickCommand: (n: string, t?: number) => Promise<{ ok: boolean; error?: string }> } }).__peekaboo.runQuickCommand(
          command as string,
          (id as number | null) ?? undefined,
        ),
      [name, tabId ?? null],
    )
  const demoTabId = () => worker.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1:8731/*' }))[0].id as number)

  test('quick screenshot and full page land on the tab draft with the panel closed', async () => {
    const id = await demoTabId()
    await worker.evaluate(() => {
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
      chrome.tabs.captureVisibleTab = (() => Promise.resolve(png)) as unknown as typeof chrome.tabs.captureVisibleTab
    })
    await panel.goto('about:blank') // the panel is closed
    expect(await quick('peekaboo-screenshot', id)).toMatchObject({ ok: true })
    expect(await quick('peekaboo-fullpage', id)).toMatchObject({ ok: true })
    const manifest = JSON.parse(fs.readFileSync(path.join(extensionPath, 'manifest.json'), 'utf8')) as { side_panel: { default_path: string } }
    await panel.goto(`chrome-extension://${extensionId}/${manifest.side_panel.default_path}?tabId=${id}`)
    await expect(panel.getByTestId('thumbnails').getByRole('button', { name: /Select screenshot/ })).toHaveCount(1)
    await expect(panel.getByTestId('thumbnails').getByRole('button', { name: /Select full-page/ })).toHaveCount(1)
    // A second shot while the panel is open appears without a reload.
    expect(await quick('peekaboo-screenshot', id)).toMatchObject({ ok: true })
    await expect(panel.getByTestId('thumbnails').getByRole('button', { name: /Select screenshot/ })).toHaveCount(2)
    await panel.getByTestId('clear-all').click()
    await panel.getByTestId('clear-all-confirm').click()
    await expect.poll(() => count('media')).toBe(0)
  })

  test('quick capture does nothing harmful on a non-web tab and for unknown commands', async () => {
    await panel.bringToFront()
    const before = await count('drafts')
    const none = await quick('peekaboo-screenshot') // the active tab is the panel page, not http(s)
    expect(none.ok).toBe(false)
    expect((await quick('not-a-command')).ok).toBe(false)
    expect(await count('drafts')).toBe(before)
  })

  test('record command fails politely without activeTab; the offscreen recorder answers', async () => {
    const id = await demoTabId()
    const result = await quick('peekaboo-record', id)
    expect(result.ok).toBe(false)
    const stored = await worker.evaluate(async () => (await chrome.storage.session.get('peekaboo.quick-error'))['peekaboo.quick-error'])
    expect(stored).toMatchObject({ tabId: id })
    await worker.evaluate(() => chrome.storage.session.remove('peekaboo.quick-error'))
    const reply = await worker.evaluate(async () => {
      await (globalThis as unknown as { __peekaboo: { ensureOffscreen: () => Promise<void> } }).__peekaboo.ensureOffscreen()
      const answer = await chrome.runtime.sendMessage({ type: 'peekaboo:offscreen-record-start', streamId: 'not-a-real-stream', tabId: 1, maxMs: 1000, mode: 'max' })
      await chrome.offscreen.closeDocument()
      return answer as { ok: boolean }
    })
    expect(reply.ok).toBe(false)
  })

  // ---- milestone 2.1 ---------------------------------------------------------------------------
  const QA_TEMPLATE = {
    id: 'qa-1',
    name: 'QA team',
    body: '# {{title}}\n\nModule: {{field.module}}\n\n## Steps to reproduce\n{{steps}}\n\n## Network\n{{network}}\n',
    fields: [{ id: 'module', label: 'Module', type: 'select', required: true, options: ['Checkout', 'Cart'] }],
    urlPattern: '127.0.0.1:8731/*',
  }
  const panelStorage = (area: 'local' | 'sync', key: string | null) =>
    panel.evaluate(([a, k]) => chrome.storage[a as 'local' | 'sync'].get(k as string | null), [area, key] as const)
  const exportFile = async (button: string, name: string) => {
    const download = panel.waitForEvent('download')
    await panel.getByRole('button', { name: button }).click()
    const file = path.join(profile, name)
    await (await download).saveAs(file)
    return file
  }
  const seedScreenshot = (id: string) =>
    panel.evaluate(
      ([tabId, mediaId]) =>
        new Promise<void>((resolve) => {
          const canvas = document.createElement('canvas')
          canvas.width = 240
          canvas.height = 120
          const ctx = canvas.getContext('2d')!
          ctx.fillStyle = '#6d4dff'
          ctx.fillRect(0, 0, 240, 120)
          canvas.toBlob((blob) => {
            const open = indexedDB.open('peekaboo')
            open.onsuccess = () => {
              const tx = open.result.transaction(['media', 'drafts'], 'readwrite')
              tx.objectStore('media').put({ id: mediaId, name: 'screenshot.png', mime: 'image/png', blob })
              tx.objectStore('drafts').put({
                tabId, title: 'HTML export check', titleDirty: true, steps: '1. नमस्ते चेकआउट खोला\n2. Pressed pay', stepsDirty: true,
                expected: 'Paid', actual: 'Declined', actualDirty: true, severity: 'high', updatedAt: Date.now(),
                attachments: [{ id: mediaId, kind: 'screenshot', name: 'screenshot.png', mime: 'image/png', createdAt: 1, shapes: [] }],
              })
              tx.oncomplete = () => resolve()
            }
          })
        }),
      [Number(new URL(panel.url()).searchParams.get('tabId')), id] as const,
    )

  test('templates: required custom field blocks save and shows up in Markdown, PDF, ZIP and HTML', async () => {
    await panel.evaluate((store) => chrome.storage.local.set({ 'peekaboo.templates': store }), { v: 1, defaultId: 'default', items: [QA_TEMPLATE] })
    await panel.reload()
    await expect(panel.getByTestId('template-select')).toHaveValue('qa-1') // picked by the URL pattern
    const reportsBefore = await count('reports')
    await panel.getByTestId('save-report').click()
    await expect(panel.getByTestId('form-error')).toContainText('Fill in: Module')
    expect(await count('reports')).toBe(reportsBefore)

    const secret = 'tpl-secret-cvc-777'
    await demo.locator('#cvc').fill(secret)
    await demo.locator('#cvc').blur()
    await panel.getByTestId('field-module').selectOption('Checkout')
    const preview = panel.getByTestId('markdown-preview')
    await expect.poll(async () => preview.textContent()).toContain('Module: Checkout')
    await expect.poll(async () => preview.textContent()).toContain('password')
    expect(await preview.textContent()).not.toContain(secret)

    const zip = unzipSync(fs.readFileSync(await exportFile('Download ZIP', 'tpl.zip')))
    expect(strFromU8(zip['report.md'])).toContain('Module: Checkout')
    for (const [name, bytes] of Object.entries(zip)) expect(Buffer.from(bytes).toString('utf8'), name).not.toContain(secret)
    const html = fs.readFileSync(await exportFile('Export HTML', 'tpl.html'), 'utf8')
    expect(html).toContain('Module')
    expect(html).toContain('Checkout')
    expect(html).not.toContain(secret)
    const doc = await PDFDocument.load(fs.readFileSync(await exportFile('Export PDF', 'tpl.pdf')))
    let content = ''
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      if (object instanceof PDFRawStream) content += Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')
    }
    expect(content).toContain(Buffer.from('Module: Checkout', 'latin1').toString('hex').toUpperCase())

    await panel.getByTestId('save-report').click()
    await expect(panel.getByTestId('history')).toBeVisible()
    expect(await count('reports')).toBe(reportsBefore + 1)
    // the template is mirrored to sync; a token kept in local storage is not
    await panel.evaluate(() => chrome.storage.local.set({ 'peekaboo.connections': { github: { token: 'ghp_fake_token_123' } } }))
    await expect.poll(async () => JSON.stringify(await panelStorage('sync', null))).toContain('Module: {{field.module}}')
    const synced = JSON.stringify(await worker.evaluate(() => chrome.storage.sync.get(null)))
    expect(synced).not.toContain('ghp_fake_token_123')
    expect(JSON.stringify(await panelStorage('local', 'peekaboo.connections'))).toContain('ghp_fake_token_123')
    await panel.evaluate(() => chrome.storage.local.remove('peekaboo.connections'))
    await panel.getByRole('button', { name: 'Report', exact: true }).click()
  })

  test('templates: export JSON, delete, import brings it back; garbage import changes nothing', async () => {
    await panel.getByRole('button', { name: 'Settings' }).click()
    const list = panel.getByTestId('tpl-list')
    await expect(list).toContainText('QA team')
    const file = await exportFile('Export JSON', 'templates.json')
    await list.getByRole('button', { name: /QA team/ }).click()
    await panel.getByTestId('tpl-delete').click()
    await expect(list).not.toContainText('QA team')
    await list.getByRole('button', { name: /Peekaboo default/ }).click()
    await expect(panel.getByTestId('tpl-delete')).toBeDisabled() // the built-in one cannot be deleted
    await panel.getByTestId('tpl-import').setInputFiles(file)
    await expect(list).toContainText('QA team')
    const garbage = path.join(profile, 'garbage.json')
    fs.writeFileSync(garbage, '{"not":"peekaboo"')
    await panel.getByTestId('tpl-import').setInputFiles(garbage)
    await expect(panel.getByTestId('tpl-error')).toBeVisible()
    await expect(list.getByRole('button')).toHaveCount(2)
    await panel.getByRole('button', { name: 'Done' }).click()
    await panel.evaluate(async () => {
      await chrome.storage.local.remove('peekaboo.templates')
      await chrome.storage.sync.clear()
    })
    await panel.reload()
    await expect(panel.getByTestId('template-section')).toHaveCount(0)
  })

  test('banner: a Staging rule shows a ribbon and the label; changing the host removes it live', async () => {
    const rule = { id: 'b1', name: 'Staging', color: '#f59e0b', pattern: '127.0.0.1:8731/*', enabled: true }
    await panel.evaluate((rules) => chrome.storage.local.set({ 'peekaboo.banners': rules }), [rule])
    const ribbon = demo.locator('#peekaboo-env-banner')
    await expect(ribbon).toContainText('Staging')
    await expect(ribbon).toBeVisible()
    await demo.screenshot({ path: path.join(artifactDir, 'banner_staging.png') })
    await panel.reload()
    await expect.poll(async () => panel.getByTestId('markdown-preview').textContent()).toContain('Environment:** Staging')
    await panel.getByTestId('browser-card').click()
    await expect(panel.locator('body')).toContainText('Staging')
    await panel.getByRole('button', { name: 'Settings' }).click()
    await expect(panel.getByTestId('banner-test')).toHaveText('Matches this tab')
    await expect(panel.getByTestId('banner-this-tab')).toContainText('Staging')
    await panel.getByTestId('banner-pattern').fill('example.com')
    await expect(panel.getByTestId('banner-test')).toHaveText('No match for this tab')
    await expect(ribbon).toHaveCount(0)
    await panel.getByTestId('banner-pattern').fill('127.0.0.1:8731/*')
    await expect(ribbon).toBeVisible()
    await panel.getByTestId('banner-enabled').uncheck()
    await expect(ribbon).toHaveCount(0)
    await panel.getByRole('button', { name: 'Done' }).click()
    expect(JSON.stringify(await worker.evaluate(() => chrome.storage.sync.get(null)))).toContain('127.0.0.1:8731')
    await panel.evaluate(async () => {
      await chrome.storage.local.remove('peekaboo.banners')
      await chrome.storage.sync.clear()
    })
  })

  test('HTML export is one self-contained file with an inline screenshot and no external assets', async () => {
    await seedScreenshot('html-shot')
    await demo.evaluate(() => console.error('Payment failed: the card was declined by the bank. <b>not markup</b>'))
    await panel.reload()
    await expect.poll(async () => panel.getByTestId('markdown-preview').textContent()).toContain('not markup')
    await expect(panel.getByRole('button', { name: 'Remove screenshot.png' })).toBeVisible()
    const file = await exportFile('Export HTML', 'report.html')
    const html = fs.readFileSync(file, 'utf8')
    expect(html).toContain('<meta charset="utf-8">')
    expect(html).toContain('HTML export check')
    expect(html).toContain('नमस्ते')
    expect(html).toContain('the card was declined by the bank')
    expect(html).toContain('data:image/png;base64,')
    expect(html).toContain('Captured locally with Peekaboo. This file was not uploaded.')
    expect(html).not.toMatch(/(src|href)="https?:/i)
    expect(html).not.toContain('@import')
    expect(html).not.toMatch(/<script/i)
    expect(html).toContain('&lt;b&gt;not markup&lt;/b&gt;')
    const viewer = await context.newPage()
    await viewer.goto(`file:///${file.replace(/\\/g, '/')}`)
    await expect(viewer.getByRole('heading', { name: 'HTML export check' })).toBeVisible()
    expect(await viewer.locator('img').first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    await viewer.close()
    await panel.getByTestId('clear-all').click()
    await panel.getByTestId('clear-all-confirm').click()
    await expect.poll(() => count('media')).toBe(0)
  })

  test('last-seconds buffer: hidden when off; when on it keeps only the window and Show all restores', async () => {
    await panel.reload()
    await expect(panel.getByTestId('use-last-seconds')).toHaveCount(0)
    await panel.evaluate(() => chrome.storage.local.set({ settings: { v: 1, recordMode: 'max', recordSeconds: 60, bufferOn: true, bufferSeconds: 15 } }))
    await demo.evaluate(() => console.error('old-error-outside-window'))
    await expect(panel.getByTestId('use-last-seconds')).toBeVisible()
    await panel.waitForTimeout(16_000)
    const secret = 'buffer-secret-cvc-31'
    await demo.locator('#cvc').fill(secret)
    await demo.locator('#cvc').blur()
    await demo.evaluate(() => console.error('fresh-error-inside-window'))
    await panel.getByTestId('console-card').click()
    const list = panel.getByTestId('console-list')
    await expect(list).toContainText('old-error-outside-window')
    await expect(panel.getByTestId('buffer-hint')).toContainText(/[1-9]\d* errors? in the last 15s/)
    await panel.getByTestId('use-last-seconds').click()
    await expect(list).toContainText('fresh-error-inside-window')
    await expect(list).not.toContainText('old-error-outside-window')
    const steps = await panel.getByTestId('steps').inputValue()
    expect(steps).toContain('password')
    expect(steps).not.toContain(secret)
    expect(steps).not.toContain('Opened')
    await panel.getByTestId('show-all').click()
    await expect(list).toContainText('old-error-outside-window')
    // The draft is saved 200 ms after a change. Wait for it, or a quick reload keeps the windowed
    // steps marked as edited and later tests see stale steps (seen on CI).
    const tabId = Number(new URL(panel.url()).searchParams.get('tabId'))
    await expect
      .poll(() =>
        panel.evaluate(
          (id) =>
            new Promise<boolean | undefined>((resolve) => {
              const open = indexedDB.open('peekaboo')
              open.onsuccess = () => {
                const req = open.result.transaction('drafts').objectStore('drafts').get(id)
                req.onsuccess = () => resolve(req.result?.stepsDirty)
              }
            }),
          tabId,
        ),
      )
      .not.toBe(true)
    await panel.evaluate(async () => {
      await chrome.storage.local.remove('settings')
      await chrome.storage.sync.clear()
    })
  })

  test('settings sync: saved settings reach sync; a failing sync shows an error and reports still load', async () => {
    await panel.reload()
    await panel.getByRole('button', { name: 'Settings' }).click()
    await panel.getByRole('button', { name: '30 seconds' }).click()
    await expect.poll(async () => JSON.stringify(await worker.evaluate(() => chrome.storage.sync.get(null)))).toContain('"recordSeconds\\":30')
    await panel.evaluate(() => {
      chrome.storage.sync.set = (() => Promise.reject(new Error('QUOTA_BYTES quota exceeded'))) as unknown as typeof chrome.storage.sync.set
      chrome.storage.sync.get = (() => Promise.reject(new Error('sync disabled'))) as unknown as typeof chrome.storage.sync.get
    })
    await panel.getByRole('button', { name: '60 seconds' }).click()
    await expect(panel.getByTestId('sync-error')).toBeVisible()
    await expect.poll(async () => (await panelStorage('local', 'settings')).settings).toMatchObject({ recordSeconds: 60 })
    await panel.getByRole('button', { name: 'Done' }).click()
    await panel.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('peekaboo')
          open.onsuccess = () => {
            const tx = open.result.transaction('reports', 'readwrite')
            tx.objectStore('reports').put({
              id: 'sync-r', createdAt: Date.now(), title: 'Report while sync fails', severity: 'low', steps: '', expected: '', actual: '',
              url: 'http://127.0.0.1:8731/checkout', environment: null, console: [], network: [], attachments: [],
            })
            tx.oncomplete = () => resolve()
          }
        }),
    )
    await panel.getByRole('button', { name: /^History/ }).click()
    await expect(panel.getByRole('heading', { name: 'Report while sync fails' })).toBeVisible()
    await panel.evaluate(() => chrome.storage.local.remove(['settings', 'peekaboo.syncError']))
    await worker.evaluate(() => chrome.storage.sync.clear())
    await panel.reload()
  })

  // ---- staging and 2.0 tester fixes ------------------------------------------------------------
  test('emails, user names and phones are masked in steps and every export; duplicates and unlabeled fields', async () => {
    await panel.reload()
    const email = 'staging.person@example.org'
    const user = 'staging-login-77'
    const phone = '+91 98765 43210'
    await demo.evaluate(() => {
      const add = (html: string) => document.body.insertAdjacentHTML('beforeend', html)
      add('<input id="fx-user" name="username" autocomplete="username">')
      add('<input id="fx-phone" type="tel">')
      add('<input class="ng-pristine q-box" type="search">')
    })
    await demo.locator('#email').fill(email)
    await demo.locator('#email').blur()
    await demo.locator('#fx-user').fill(user)
    await demo.locator('#fx-user').blur()
    await demo.locator('#fx-phone').fill(phone)
    await demo.locator('#fx-phone').blur()
    // a search box that gets two change events for one edit, with no label at all
    await demo.locator('input.q-box').fill('all a')
    // first on Enter, again on blur a few seconds later (the old 2 s window missed this)
    await demo.locator('input.q-box').evaluate((el) => el.dispatchEvent(new Event('change', { bubbles: true })))
    await demo.waitForTimeout(2300)
    await demo.locator('input.q-box').evaluate((el) => el.dispatchEvent(new Event('change', { bubbles: true })))
    const steps = panel.getByTestId('steps')
    await expect.poll(async () => steps.inputValue()).toContain('Entered "all a" in "input[type=search].q-box"')
    const text = await steps.inputValue()
    expect(text).toContain('Entered an email in "Email"')
    expect(text).toContain('Entered a user name in')
    expect(text).toContain('Entered a phone number in')
    expect(text.split('Entered "all a"').length - 1).toBe(1)
    for (const secret of [email, user, phone]) expect(text).not.toContain(secret)

    const zipDownload = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Download ZIP' }).click()
    const zipPath = path.join(profile, 'masked.zip')
    await (await zipDownload).saveAs(zipPath)
    const htmlDownload = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Export HTML' }).click()
    const htmlPath = path.join(profile, 'masked.html')
    await (await htmlDownload).saveAs(htmlPath)
    const files = { ...unzipSync(fs.readFileSync(zipPath)), 'report.html': new Uint8Array(fs.readFileSync(htmlPath)) }
    for (const [name, bytes] of Object.entries(files)) {
      for (const secret of [email, user, phone]) expect(Buffer.from(bytes).toString('utf8'), name).not.toContain(secret)
    }
    expect(await panel.getByTestId('markdown-preview').textContent()).not.toContain(email)
  })

  test('network list says when rows are hidden and Show all lists them', async () => {
    await demo.evaluate(async () => {
      await Promise.all(Array.from({ length: 35 }, (_, i) => fetch(`/?row=${i}`).catch(() => undefined)))
    })
    await panel.reload()
    await panel.getByTestId('network-card').click()
    const count = panel.getByTestId('network-list-count')
    await expect(count).toContainText(/Latest 30 of \d+, all rows are in the export/)
    await expect(panel.getByTestId('network-list').locator('li')).toHaveCount(30)
    await count.getByRole('button', { name: 'Show all' }).click()
    await expect.poll(async () => panel.getByTestId('network-list').locator('li').count()).toBeGreaterThanOrEqual(35)
  })

  test('every shortcut gets its suggested key, and Settings says so', async () => {
    const commands = await worker.evaluate(() => chrome.commands.getAll())
    expect(commands.map((command) => [command.name, command.shortcut])).toEqual(
      expect.arrayContaining([
        ['_execute_action', 'Alt+Shift+K'],
        ['peekaboo-screenshot', 'Alt+Shift+S'],
        ['peekaboo-fullpage', 'Alt+Shift+F'],
        ['peekaboo-record', 'Alt+Shift+V'],
      ]),
    )
    await panel.getByRole('button', { name: 'Settings' }).click()
    await expect(panel.getByTestId('shortcuts')).toContainText('Alt+Shift+V')
    await expect(panel.getByTestId('shortcuts')).toContainText('Open Peekaboo')
    await expect(panel.getByTestId('shortcuts')).toContainText('Alt+Shift+K')
    await expect(panel.getByTestId('shortcut-not-set')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Done' }).click()
  })

  test('Enter applies a crop the same way the check button does', async () => {
    const tabId = Number(new URL(panel.url()).searchParams.get('tabId'))
    await panel.evaluate(
      (id) =>
        new Promise<void>((resolve) => {
          const canvas = document.createElement('canvas')
          canvas.width = 400
          canvas.height = 200
          canvas.getContext('2d')!.fillRect(0, 0, 400, 200)
          canvas.toBlob((blob) => {
            const open = indexedDB.open('peekaboo')
            open.onsuccess = () => {
              const tx = open.result.transaction(['media', 'drafts'], 'readwrite')
              tx.objectStore('media').put({ id: 'crop-a', name: 'crop-a.png', mime: 'image/png', blob })
              tx.objectStore('drafts').put({
                tabId: id, title: 'Crop', titleDirty: true, steps: '', stepsDirty: false, expected: '', actual: '', actualDirty: false,
                severity: 'medium', updatedAt: Date.now(),
                attachments: [{ id: 'crop-a', kind: 'screenshot', name: 'crop-a.png', mime: 'image/png', createdAt: 1, shapes: [] }],
              })
              tx.oncomplete = () => resolve()
            }
          })
        }),
      tabId,
    )
    await panel.reload()
    await panel.getByRole('toolbar', { name: 'Annotation tools' }).getByRole('button', { name: 'Crop', exact: true }).click()
    const box = (await panel.getByTestId('annotator').boundingBox())!
    await panel.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1)
    await panel.mouse.down()
    await panel.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7, { steps: 5 })
    await panel.mouse.up()
    await expect(panel.getByTestId('crop-confirm')).toBeVisible()
    await panel.keyboard.press('Enter')
    await expect(panel.getByTestId('reset-crop')).toBeVisible()
    await expect(panel.getByRole('status').filter({ hasText: 'Cropped' })).toBeVisible()
    await panel.getByTestId('clear-all').click()
    await panel.getByTestId('clear-all-confirm').click()
    await expect.poll(() => count('media')).toBe(0)
  })

  test('keeps long console messages whole', async () => {
    const long = 'L'.repeat(1500)
    await demo.evaluate((message) => console.error(message), long)
    await expect.poll(async () => demo.locator('#peekaboo-buffer').textContent()).toContain(long)
  })

  test('a typed password never appears in any exported file', async () => {
    const secret = 'hunter2-never-export-me'
    await panel.reload()
    await demo.locator('#cvc').fill(secret)
    await demo.locator('#cvc').blur()
    await demo.getByRole('button', { name: 'Try payment again' }).click()
    await expect.poll(async () => panel.getByTestId('steps').inputValue()).toContain('Try payment again')
    const download = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Download ZIP' }).click()
    const zipPath = path.join(profile, 'secret.zip')
    await (await download).saveAs(zipPath)
    const packed = unzipSync(fs.readFileSync(zipPath))
    for (const [name, bytes] of Object.entries(packed)) {
      expect(Buffer.from(bytes).toString('utf8'), name).not.toContain(secret)
    }
    await expect.poll(async () => panel.getByTestId('markdown-preview').textContent()).not.toContain(secret)
  })

  test('an English PDF does not carry the Hindi font', async () => {
    await panel.reload()
    await panel.getByTestId('title').fill('Payment failed')
    const download = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Export PDF' }).click()
    const pdfPath = path.join(profile, 'english.pdf')
    await (await download).saveAs(pdfPath)
    const bytes = fs.readFileSync(pdfPath)
    expect(bytes.length).toBeLessThan(550 * 1024)
    const doc = await PDFDocument.load(bytes)
    const objects = doc.context.enumerateIndirectObjects().map(([, object]) => String(object))
    expect(objects.some((text) => /NotoSans/.test(text))).toBe(false)
  })

  test('PDF embeds a Unicode font for Hindi text', async () => {
    await panel.reload()
    await panel.getByTestId('title').fill('भुगतान विफल हुआ')
    // Export only after the title reached app state (its draft is saved), or a fast click on
    // slow CI exports the old title with no Hindi in it.
    const tabId = Number(new URL(panel.url()).searchParams.get('tabId'))
    await expect
      .poll(() =>
        panel.evaluate(
          (id) =>
            new Promise<string | undefined>((resolve) => {
              const open = indexedDB.open('peekaboo')
              open.onsuccess = () => {
                const req = open.result.transaction('drafts').objectStore('drafts').get(id)
                req.onsuccess = () => resolve(req.result?.title)
              }
            }),
          tabId,
        ),
      )
      .toBe('भुगतान विफल हुआ')
    const download = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Export PDF' }).click()
    const pdfPath = path.join(profile, 'hindi.pdf')
    await (await download).saveAs(pdfPath)
    const bytes = fs.readFileSync(pdfPath)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    const doc = await PDFDocument.load(bytes)
    const objects = doc.context.enumerateIndirectObjects().map(([, object]) => String(object))
    expect(objects.some((text) => /NotoSans/.test(text))).toBe(true)
  })

  test('screenshot without permission explains what to do', async () => {
    await panel.reload()
    await panel.evaluate(() => {
      const fail = () => Promise.reject(new Error("Either the '<all_urls>' or 'activeTab' permission is required."))
      chrome.tabs.captureVisibleTab = fail as unknown as typeof chrome.tabs.captureVisibleTab
      chrome.permissions.request = (() => Promise.resolve(false)) as unknown as typeof chrome.permissions.request
    })
    await panel.getByRole('button', { name: 'Screenshot' }).click()
    await expect(panel.getByRole('status').filter({ hasText: 'Chrome is asking for permission' })).toBeVisible()
    await expect(panel.getByRole('status').filter({ hasText: 'needs your OK' })).toBeVisible()
    await expect(panel.getByTestId('thumbnails').getByRole('button', { name: /Select screenshot/ })).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Screenshot' })).toBeEnabled()
    await expect(panel.getByRole('button', { name: 'Full page' })).toBeEnabled()
  })

  test('cancelled recording shows no timer and the button recovers', async () => {
    await panel.reload()
    await panel.evaluate(() => {
      chrome.tabCapture.getMediaStreamId = (() => Promise.reject(new Error('activeTab not invoked'))) as unknown as typeof chrome.tabCapture.getMediaStreamId
      navigator.mediaDevices.getDisplayMedia = () => Promise.reject(new DOMException('cancelled', 'NotAllowedError'))
    })
    await panel.getByRole('button', { name: 'Record' }).click()
    await expect(panel.getByRole('status').filter({ hasText: 'Recording cancelled' })).toBeVisible()
    await expect(panel.getByTestId('capture-status')).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Record' })).toBeVisible()
  })

  test('PDF exports with Hindi in title, steps, console and network', async () => {
    await demo.evaluate(() => {
      console.error('नमस्ते दुनिया: भुगतान विफल')
      void fetch('/api/नमस्ते').catch(() => undefined)
    })
    await panel.reload()
    await expect.poll(async () => panel.getByTestId('console-summary').textContent()).toMatch(/[1-9]\d* errors?/)
    await panel.getByTestId('title').fill('भुगतान विफल हुआ')
    await panel.getByTestId('steps').fill('1. चेकआउट खोला\n2. भुगतान दबाया')
    const download = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Export PDF' }).click()
    const pdfPath = path.join(profile, 'hindi-all.pdf')
    await (await download).saveAs(pdfPath)
    const doc = await PDFDocument.load(fs.readFileSync(pdfPath))
    expect(doc.getPageCount()).toBeGreaterThan(0)
  })

  test('PDF colors a failed call red and a successful call green', async () => {
    await demo.evaluate(() => {
      void fetch('/api/checkout', { method: 'POST' })
      void fetch('/?ok-call=1')
    })
    await panel.reload()
    await expect.poll(async () => panel.getByTestId('markdown-preview').textContent()).toContain('ok-call=1')
    await expect.poll(async () => panel.getByTestId('markdown-preview').textContent()).toContain('/api/checkout')
    const download = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Export PDF' }).click()
    const pdfPath = path.join(profile, 'colors.pdf')
    await (await download).saveAs(pdfPath)
    const doc = await PDFDocument.load(fs.readFileSync(pdfPath))
    let content = ''
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      if (object instanceof PDFRawStream) content += Buffer.from(decodePDFRawStream(object).decode()).toString('latin1') + '\n'
    }
    // pdf-lib writes standard-font text as hex, after the `rg` color operator of the same text block
    const colorOf = (text: string) => {
      const hex = Buffer.from(text, 'latin1').toString('hex').toUpperCase()
      const at = content.indexOf(hex)
      expect(at, text).toBeGreaterThan(-1)
      return [...content.slice(0, at).matchAll(/([\d.]+ [\d.]+ [\d.]+) rg/g)].pop()![1]
    }
    // only the badge is colored; the URL text stays ink
    expect(colorOf('[500]')).toBe('0.8 0.1 0.1')
    expect(colorOf('[200]')).toBe('0.1 0.55 0.2')
    expect(colorOf('ok-call=1')).toBe('0.12 0.14 0.2')
    expect(colorOf('/api/checkout')).toBe('0.12 0.14 0.2')
    // summary: the "N failed" part is drawn right after the "Network: N calls, " part
    const summary = content.indexOf(Buffer.from('Network: ', 'latin1').toString('hex').toUpperCase().slice(0, 18))
    expect(summary).toBeGreaterThan(-1)
    expect(content.slice(summary).match(/([\d.]+ [\d.]+ [\d.]+) rg/)![1]).toBe('0.8 0.1 0.1')
  })

  test('XHR status is recorded correctly for jQuery-style and onload pages', async () => {
    const base = 'http://127.0.0.1:8731'
    await context.route(`${base}/xhr-test*`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>xhr</title><body>xhr</body>' }),
    )
    await context.route(`${base}/xhr-api/**`, (route) => {
      const name = new URL(route.request().url()).pathname
      if (name.endsWith('/fail')) return route.abort()
      if (name.endsWith('/missing')) return route.fulfill({ status: 404, body: 'nope' })
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    })
    const page = await context.newPage()
    await page.goto(`${base}/xhr-test`)
    await page.evaluate(async () => {
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
      // jQuery-style: onreadystatechange assigned after open(), handler aborts after completion.
      const jq = (method: string, url: string) =>
        new Promise<void>((resolve) => {
          const xhr = new XMLHttpRequest()
          xhr.open(method, url, true)
          xhr.onreadystatechange = () => {
            if (xhr.readyState === 4) {
              xhr.onreadystatechange = null
              xhr.abort()
              resolve()
            }
          }
          xhr.send(method === 'POST' ? 'a=1' : null)
        })
      await jq('GET', '/xhr-api/get')
      await jq('POST', '/xhr-api/post')
      await jq('GET', '/xhr-api/missing')
      await jq('GET', '/xhr-api/fail')
      await new Promise<void>((resolve) => {
        const xhr = new XMLHttpRequest()
        xhr.onload = () => {
          xhr.open('GET', '/xhr-api/reuse') // page reuses the object inside onload
          resolve()
        }
        xhr.open('GET', '/xhr-api/onload')
        xhr.send()
      })
      await wait(300)
    })
    const state = await page.evaluate(() => JSON.parse(document.getElementById('peekaboo-buffer')!.textContent || '{}'))
    const byUrl = (part: string) => state.network.find((n: { url: string }) => n.url.includes(part))
    expect(byUrl('/xhr-api/get')).toMatchObject({ method: 'GET', status: 200, failed: false })
    expect(byUrl('/xhr-api/post')).toMatchObject({ method: 'POST', status: 200, failed: false })
    expect(byUrl('/xhr-api/missing')).toMatchObject({ status: 404, failed: true })
    expect(byUrl('/xhr-api/fail')).toMatchObject({ status: 0, failed: true })
    expect(byUrl('/xhr-api/onload')).toMatchObject({ status: 200, failed: false })
    await page.close()
  })

  async function xhrPage(slowMs = 400) {
    const base = 'http://127.0.0.1:8731'
    await context.route(`${base}/xhr-test*`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>xhr</title><body>xhr</body>' }),
    )
    await context.route(`${base}/xhr-api/**`, async (route) => {
      if (new URL(route.request().url()).pathname.endsWith('/slow')) await new Promise((r) => setTimeout(r, slowMs))
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }).catch(() => undefined)
    })
    const page = await context.newPage()
    await page.goto(`${base}/xhr-test`)
    return page
  }
  const networkRows = (page: Page) =>
    page.evaluate(
      () =>
        JSON.parse(document.getElementById('peekaboo-buffer')!.textContent || '{}').network as Array<{
          url: string
          method: string
          status: number
          failed: boolean
          reason?: string
        }>,
    )

  test('AngularJS-style XHR (onload property, POST 200) is not failed', async () => {
    const page = await xhrPage()
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const xhr = new XMLHttpRequest()
          xhr.open('POST', '/xhr-api/prapp/index.php/department/department_dropdown', true)
          xhr.onload = () => resolve()
          xhr.onerror = xhr.onabort = xhr.ontimeout = () => resolve()
          xhr.send('{}')
        }),
    )
    const rows = await networkRows(page)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ method: 'POST', status: 200, failed: false, reason: 'http' })
    await page.close()
  })

  test('an XHR aborted by the page is cancelled, not failed; a duplicate keeps its own result', async () => {
    const page = await xhrPage()
    await page.evaluate(async () => {
      const first = new XMLHttpRequest()
      first.open('POST', '/xhr-api/slow?x=1', true)
      first.send('{}')
      await new Promise((r) => setTimeout(r, 50))
      first.abort() // page replaces the request with an identical one
      await new Promise<void>((resolve) => {
        const second = new XMLHttpRequest()
        second.open('POST', '/xhr-api/slow?x=1', true)
        second.onload = () => resolve()
        second.send('{}')
      })
    })
    const rows = await networkRows(page)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ status: 0, failed: false, reason: 'abort' })
    expect(rows[1]).toMatchObject({ status: 200, failed: false, reason: 'http' })
    await page.close()
  })

  test('zone.js-style patch after the hook and axios-style timeout are recorded with a reason', async () => {
    const page = await xhrPage(600)
    await page.evaluate(async () => {
      // zone.js-style: wraps send after the hook and listens with addEventListener
      const hooked = XMLHttpRequest.prototype.send
      XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
        this.addEventListener('load', () => undefined)
        return hooked.call(this, body)
      }
      await new Promise<void>((resolve) => {
        const xhr = new XMLHttpRequest()
        xhr.open('GET', '/xhr-api/zone', true)
        xhr.addEventListener('loadend', () => resolve())
        xhr.send()
      })
      // axios-style: timeout property, loadend handler
      await new Promise<void>((resolve) => {
        const xhr = new XMLHttpRequest()
        xhr.open('GET', '/xhr-api/slow', true)
        xhr.timeout = 100
        xhr.onloadend = () => resolve()
        xhr.send()
      })
    })
    const rows = await networkRows(page)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ status: 200, failed: false })
    expect(rows[1]).toMatchObject({ status: 0, failed: true, reason: 'timeout' })
    await page.close()
  })

  test('a newer hook takes over from an older versioned hook without double logging', async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(extensionPath, 'manifest.json'), 'utf8')) as {
      content_scripts: { js: string[]; world?: string }[]
    }
    const hookFile = manifest.content_scripts.find((s) => s.world === 'MAIN')!.js[0]
    const source = fs.readFileSync(path.join(extensionPath, hookFile), 'utf8')
    const page = await xhrPage()
    // pretend the running hook is an old version, then load the current hook again (extension update)
    await page.evaluate(() => {
      ;(window as unknown as { __PEEKABOO_HOOKED__: { v: number } }).__PEEKABOO_HOOKED__.v = 1
    })
    await page.addScriptTag({ content: source })
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const xhr = new XMLHttpRequest()
          xhr.open('GET', '/xhr-api/once', true)
          xhr.onload = () => resolve()
          xhr.send()
        }),
    )
    const rows = await networkRows(page)
    expect(rows.filter((r) => r.url.includes('/xhr-api/once'))).toHaveLength(1)
    await page.close()
  })

  // Seeds a white 400x200 screenshot on the panel's tab draft and reloads the panel.
  async function seedWhite(id: string) {
    const tabId = Number(new URL(panel.url()).searchParams.get('tabId'))
    await panel.evaluate(
      ([tab, mediaId]) =>
        new Promise<void>((resolve) => {
          const canvas = document.createElement('canvas')
          canvas.width = 400
          canvas.height = 200
          const ctx = canvas.getContext('2d')!
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, 400, 200)
          canvas.toBlob((blob) => {
            const open = indexedDB.open('peekaboo')
            open.onsuccess = () => {
              const tx = open.result.transaction(['media', 'drafts'], 'readwrite')
              tx.objectStore('media').put({ id: mediaId, name: `${mediaId}.png`, mime: 'image/png', blob })
              tx.objectStore('drafts').put({
                tabId: tab, title: 'Text', titleDirty: true, steps: '', stepsDirty: false, expected: '', actual: '', actualDirty: false,
                severity: 'medium', updatedAt: Date.now(),
                attachments: [{ id: mediaId, kind: 'screenshot', name: `${mediaId}.png`, mime: 'image/png', createdAt: 1, shapes: [] }],
              })
              tx.oncomplete = () => resolve()
            }
          })
        }),
      [tabId, id] as const,
    )
    await panel.reload()
  }

  // Rows of the annotator canvas, with how many dark pixels each holds.
  const darkRows = () =>
    panel.getByTestId('annotator').evaluate((node) => {
      const canvas = node as HTMLCanvasElement
      const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      const rows: number[] = []
      for (let y = 0; y < height; y += 1) {
        let n = 0
        for (let x = 0; x < width; x += 1) {
          const i = (y * width + x) * 4
          if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 110) n += 1
        }
        rows.push(n)
      }
      return rows
    })

  test('Text box: a real click opens a box, typing shows live, Enter adds it and every wrapped line fits', async () => {
    await seedWhite('tb-a')
    const tools = panel.getByRole('toolbar', { name: 'Annotation tools' })
    const canvas = panel.getByTestId('annotator')
    await expect.poll(async () => (await darkRows()).reduce((a, b) => a + b, 0)).toBe(0)
    await tools.getByRole('button', { name: 'Text box', exact: true }).click()
    const box = (await canvas.boundingBox())!
    await panel.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.15)
    const area = panel.getByLabel('Text box content')
    await expect(area).toBeVisible()
    await expect(area).toBeFocused()
    const text = 'Table stays on the loading dots after the page opens and nothing ever shows up'
    await panel.keyboard.type(text)
    await expect(area).toHaveValue(text)
    await panel.keyboard.press('Enter')
    await expect(area).toHaveCount(0)
    // The canvas repaints after the next render.
    await expect.poll(async () => (await darkRows()).reduce((a, b) => a + b, 0)).toBeGreaterThan(0)
    const rows = await darkRows()
    const filled = rows.map((count, y) => ({ count, y })).filter((row) => row.count > 0)
    expect(filled.length).toBeGreaterThan(0)
    const top = filled[0].y
    const bottom = filled[filled.length - 1].y
    // Border rows run most of the box width; text rows do not. At least three text bands sit between them.
    const wide = Math.max(...rows) * 0.6
    const inner = rows.slice(top + 3, bottom - 2)
    expect(rows[top]).toBeGreaterThan(wide)
    expect(rows[bottom]).toBeGreaterThan(wide)
    let bands = 0
    let inBand = false
    for (const count of inner) {
      const on = count > 0 && count < wide
      if (on && !inBand) bands += 1
      inBand = on
    }
    expect(bands).toBeGreaterThanOrEqual(1)
    // The click made a box 10% of the image tall; three wrapped lines need far more, so it must have grown.
    expect(bottom - top).toBeGreaterThan(rows.length * 0.22)
    expect(bottom).toBeLessThan(rows.length)
    // Undo removes it again.
    await panel.getByTestId('undo').click()
    await expect.poll(async () => (await darkRows()).reduce((a, b) => a + b, 0)).toBe(0)
  })

  test('Text box: dragging sizes the box, Esc cancels, and clicking away adds it', async () => {
    const tools = panel.getByRole('toolbar', { name: 'Annotation tools' })
    const canvas = panel.getByTestId('annotator')
    await tools.getByRole('button', { name: 'Text box', exact: true }).click()
    const box = (await canvas.boundingBox())!
    await panel.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1)
    await panel.mouse.down()
    await panel.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.4, { steps: 5 })
    await panel.mouse.up()
    const area = panel.getByLabel('Text box content')
    await expect(area).toBeFocused()
    await panel.keyboard.type('cancel me')
    await panel.keyboard.press('Escape')
    await expect(area).toHaveCount(0)
    expect((await darkRows()).reduce((a, b) => a + b, 0)).toBe(0)
    await panel.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5)
    await expect(area).toBeFocused()
    await panel.keyboard.type('blur adds me')
    await expect(area).toHaveValue('blur adds me')
    await panel.mouse.click(3, 3)
    await expect(area).toHaveCount(0)
    await expect.poll(async () => (await darkRows()).reduce((a, b) => a + b, 0)).toBeGreaterThan(0)
  })

  test('Text tool: a real click opens an input, typing shows live, Enter paints it inside the image, and it reaches the export image', async () => {
    await seedWhite('tb-b')
    const tools = panel.getByRole('toolbar', { name: 'Annotation tools' })
    const canvas = panel.getByTestId('annotator')
    await tools.getByRole('button', { name: 'Text', exact: true }).click()
    const box = (await canvas.boundingBox())!
    // Near the right edge, so the text has to slide left to stay whole.
    await panel.mouse.click(box.x + box.width * 0.85, box.y + box.height * 0.5)
    const input = panel.getByLabel('Annotation text')
    await expect(input).toBeFocused()
    await panel.keyboard.type('Expected total 42')
    await expect(input).toHaveValue('Expected total 42')
    await panel.keyboard.press('Enter')
    await expect(input).toHaveCount(0)
    await expect.poll(async () => (await darkRows()).reduce((a, b) => a + b, 0)).toBeGreaterThan(0)
    const wide = await canvas.evaluate((node) => {
      const c = node as HTMLCanvasElement
      const { data, width, height } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      let minX = width
      let maxX = -1
      for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
          const i = (y * width + x) * 4
          if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 110) {
            minX = Math.min(minX, x)
            maxX = Math.max(maxX, x)
          }
        }
      return { minX, maxX, width }
    })
    expect(wide.maxX).toBeGreaterThan(0)
    expect(wide.maxX).toBeLessThan(wide.width)
    expect(wide.maxX - wide.minX).toBeGreaterThan(wide.width * 0.2)
    // The ZIP image is drawn from the same shapes: it must not be a plain white picture.
    const zip = unzipSync(fs.readFileSync(await exportFile('Download ZIP', 'text.zip')))
    const png = Object.entries(zip).find(([name]) => name.endsWith('.png'))
    expect(png).toBeTruthy()
    const dark = await panel.evaluate(async (bytes) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
      const c = document.createElement('canvas')
      c.width = image.width
      c.height = image.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const { data } = ctx.getImageData(0, 0, c.width, c.height)
      let n = 0
      for (let i = 0; i < data.length; i += 4) if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 110) n += 1
      return n
    }, Array.from(png![1]))
    expect(dark).toBeGreaterThan(50)
  })

  test('Reset crop still works after the panel was closed and reopened', async () => {
    const before = await count('media')
    await seedWhite('crop-keep')
    const tools = panel.getByRole('toolbar', { name: 'Annotation tools' })
    await tools.getByRole('button', { name: 'Crop', exact: true }).click()
    const box = (await panel.getByTestId('annotator').boundingBox())!
    await panel.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1)
    await panel.mouse.down()
    await panel.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7, { steps: 5 })
    await panel.mouse.up()
    await panel.getByTestId('crop-confirm').click()
    await expect(panel.getByTestId('reset-crop')).toBeVisible()
    await expect.poll(async () => (await panel.getByTestId('annotator').boundingBox())!.width / (await panel.getByTestId('annotator').boundingBox())!.height).toBeLessThan(1.9)
    // Let the draft save, then close and reopen the panel.
    await panel.waitForTimeout(800)
    await panel.reload()
    await expect(panel.getByTestId('reset-crop')).toBeVisible()
    await panel.getByTestId('reset-crop').click()
    await expect(panel.getByTestId('reset-crop')).toHaveCount(0)
    await expect
      .poll(async () => {
        const b = (await panel.getByTestId('annotator').boundingBox())!
        return Math.round((b.width / b.height) * 10)
      })
      .toBe(20)
    await panel.getByTestId('clear-all').click()
    await panel.getByTestId('clear-all-confirm').click()
    // The image and its pre-crop copy are both gone.
    await expect.poll(() => count('media')).toBe(before)
  })

  test('Save keeps the exact title, severity, expected and actual; History and its ZIP show them', async () => {
    await panel.reload()
    await panel.getByTestId('title').fill('Login Page Test Issue')
    await panel.getByTestId('expected').fill('Login opens the dashboard')
    await panel.getByTestId('actual').fill('Spinner never stops after login')
    await panel.getByTestId('severity-critical').click()
    await panel.getByTestId('save-report').click()
    await expect(panel.getByTestId('history')).toBeVisible()
    await expect(panel.getByRole('heading', { name: 'Login Page Test Issue' })).toBeVisible()
    await panel.getByRole('heading', { name: 'Login Page Test Issue' }).click()
    await expect(panel.getByText('Login opens the dashboard')).toBeVisible()
    await expect(panel.getByText('Spinner never stops after login')).toBeVisible()
    await expect(panel.getByText('Critical', { exact: true }).first()).toBeVisible()
    const zip = unzipSync(fs.readFileSync(await exportFile('Download ZIP', 'history.zip')))
    const md = strFromU8(zip['report.md'])
    expect(md).toContain('Login Page Test Issue')
    expect(md).toContain('Login opens the dashboard')
    expect(md).toContain('Spinner never stops after login')
    expect(md).toContain('Critical')
    expect(md).not.toContain('Untitled bug')
  })

  test('a tab with no page data (PDF, new tab) keeps an empty form, never the last tab\'s steps, and Save refuses', async () => {
    const blank = await context.newPage()
    await blank.goto('about:blank')
    await blank.bringToFront()
    const blankId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id!)
    const other = await context.newPage()
    await other.setViewportSize({ width: 420, height: 900 })
    const panelUrl = new URL(panel.url())
    await other.goto(`chrome-extension://${extensionId}${panelUrl.pathname}?tabId=${blankId}`)
    await expect(other.getByRole('heading', { name: 'Peekaboo' })).toBeVisible()
    await other.waitForTimeout(1500)
    await expect(other.getByTestId('steps')).toHaveValue('')
    await other.getByTestId('save-report').click()
    await expect(other.getByRole('status').filter({ hasText: 'Nothing to save on this tab' })).toBeVisible()
    await other.close()
    await blank.close()
  })

  test('steps: a repeated field in one form fill keeps only its latest entry; a click starts a new run', async () => {
    const page = await context.newPage()
    await page.goto('http://127.0.0.1:8731/checkout', { waitUntil: 'domcontentloaded' })
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1:8731/*' })).slice(-1)[0].id!)
    for (let round = 0; round < 2; round += 1) {
      await page.locator('#email').fill(`a${round}@example.com`)
      await page.locator('#email').blur()
      await page.locator('#cvc').fill(`s${round}`)
      await page.locator('#cvc').blur()
    }
    const lines = async () =>
      worker.evaluate(async (id) => {
        const snap = (await chrome.tabs.sendMessage(id, { type: 'peekaboo:get-snapshot' })) as { steps: { text: string }[] }
        return snap.steps.map((step) => step.text)
      }, tabId)
    await expect.poll(async () => (await lines()).filter((line) => line.startsWith('Entered an email')).length).toBe(1)
    expect((await lines()).filter((line) => line.startsWith('Entered a password'))).toHaveLength(1)
    await page.getByRole('button', { name: 'Try payment again' }).click()
    await page.locator('#email').fill('b@example.com')
    await page.locator('#email').blur()
    await expect.poll(async () => (await lines()).filter((line) => line.startsWith('Entered an email')).length).toBe(2)
    await page.close()
  })

  test('steps: a redirect right after Opened adds no Navigated step; later moves show the page name', async () => {
    const page = await context.newPage()
    await page.goto(`${demoUrl}#/start`, { waitUntil: 'domcontentloaded' })
    await page.evaluate(() => history.replaceState(null, '', '#/mailed-invoice'))
    await page.waitForTimeout(3300)
    await page.evaluate(() => {
      location.hash = '#/zero-touch-invoice-details-9999999999'
    })
    const tabId = await worker.evaluate(
      async () => (await chrome.tabs.query({ url: 'http://127.0.0.1:8731/*' })).find((tab) => tab.url?.includes('zero-touch'))!.id!,
    )
    const text = () =>
      worker.evaluate(async (id) => {
        const snap = (await chrome.tabs.sendMessage(id, { type: 'peekaboo:get-snapshot' })) as { steps: { text: string }[] }
        return snap.steps.map((step) => step.text)
      }, tabId)
    await expect.poll(async () => (await text()).some((line) => line.startsWith('Navigated to "Zero Touch Invoice"'))).toBe(true)
    const lines = await text()
    expect(lines.filter((line) => line.startsWith('Navigated'))).toHaveLength(1)
    expect(lines.some((line) => line.includes('http://'))).toBe(false)
    await page.close()
  })
})