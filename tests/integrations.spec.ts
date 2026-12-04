import { test, expect, chromium, type BrowserContext, type Page, type Route, type Request } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Every tracker host is mocked with context.route. No test talks to a live API.
const extensionPath = path.resolve('dist')
const demoUrl = 'http://127.0.0.1:8731/checkout'
const TOKEN = 'ghp_FAKE_never_leaves_device_123'
const SECRET = 'int-secret-cvc-4242'

type Seen = { method: string; url: string; headers: Record<string, string>; body: string }

test.describe.serial('tracker integrations (mocked)', () => {
  let context: BrowserContext
  let panel: Page
  let demo: Page
  let panelUrl = ''
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'peekaboo-int-'))
  const seen: Seen[] = []
  // Current answer per "METHOD host+path" prefix; tests swap these to simulate outages and 401s.
  const answers = new Map<string, { status: number; body: unknown; headers?: Record<string, string> }>()

  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,OPTIONS',
  }

  async function handle(route: Route, request: Request) {
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const url = new URL(request.url())
    const body = request.postDataBuffer()?.toString('latin1') ?? ''
    seen.push({ method: request.method(), url: request.url(), headers: await request.allHeaders(), body })
    let key = `${request.method()} ${url.host}${url.pathname}`
    if (url.host === 'api.linear.app') key += body.includes('fileUpload') ? '#upload' : body.includes('issueCreate') ? '#create' : '#viewer'
    const match = [...answers.keys()].filter((prefix) => key.startsWith(prefix)).sort((a, b) => b.length - a.length)[0]
    const answer = match ? answers.get(match)! : { status: 404, body: { message: 'not mocked' } }
    return route.fulfill({ status: answer.status, headers: { ...cors, 'content-type': 'application/json', ...answer.headers }, body: JSON.stringify(answer.body) })
  }

  const issuePosts = () => seen.filter((item) => item.method === 'POST' && item.url === 'https://api.github.com/repos/acme/app/issues').length
  const requests = (prefix: string) => seen.filter((item) => `${item.method} ${item.url}`.startsWith(prefix))

  test.beforeAll(async () => {
    context = await chromium.launchPersistentContext(profile, {
      headless: false,
      viewport: { width: 1280, height: 900 },
      args: ['--no-sandbox', '--disable-dev-shm-usage', `--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    })
    for (const host of ['api.github.com', 'acme.atlassian.net', 'api.trello.com', 'dev.azure.com', 'api.linear.app', 'uploads.linear.app']) {
      await context.route(`https://${host}/**`, handle)
    }
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    const id = new URL(worker.url()).host
    demo = context.pages()[0] ?? (await context.newPage())
    await demo.goto(demoUrl)
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1:8731/*' }))[0].id)
    const manifest = JSON.parse(fs.readFileSync(path.join(extensionPath, 'manifest.json'), 'utf8')) as { side_panel: { default_path: string }; optional_host_permissions: string[] }
    expect(manifest.optional_host_permissions).toEqual(expect.arrayContaining(['https://api.github.com/*', 'https://*.atlassian.net/*', 'https://api.trello.com/*', 'https://dev.azure.com/*', 'https://api.linear.app/*']))
    panel = await context.newPage()
    await panel.setViewportSize({ width: 420, height: 1000 })
    panelUrl = `chrome-extension://${id}/${manifest.side_panel.default_path}?tabId=${tabId}`
    await panel.goto(panelUrl)
  })

  test.afterAll(async () => {
    await context?.close()
    fs.rmSync(profile, { recursive: true, force: true })
  })

  const grant = (answer: boolean) =>
    panel.evaluate((value) => {
      chrome.permissions.request = (() => Promise.resolve(value)) as unknown as typeof chrome.permissions.request
    }, answer)

  const storage = (area: 'local' | 'sync') => panel.evaluate((a) => chrome.storage[a as 'local'].get(null), area).then((all) => JSON.stringify(all))

  async function openSettings() {
    await panel.getByRole('button', { name: 'Settings' }).click()
    await expect(panel.getByTestId('connections')).toBeVisible()
  }

  async function seedConnection(connection: Record<string, unknown>) {
    await panel.evaluate(async (item) => {
      const key = 'peekaboo.connections'
      const current = ((await chrome.storage.local.get(key))[key] as { items: unknown[] } | undefined)?.items ?? []
      await chrome.storage.local.set({ [key]: { v: 1, items: [...current, item] } })
    }, connection)
  }

  async function openReport() {
    await panel.goto(panelUrl)
    await panel.getByRole('button', { name: /^History/ }).click()
    await panel.getByRole('heading', { name: 'Card declined at checkout' }).click()
    await expect(panel.getByRole('button', { name: 'Back to history' })).toBeVisible()
  }

  async function pick(provider: string) {
    const option = panel.getByTestId('send-target').locator('option', { hasText: provider })
    await panel.getByTestId('send-target').selectOption({ value: (await option.getAttribute('value'))! })
  }

  test('a saved report with a screenshot and a typed password', async () => {
    const tabId = Number(new URL(panelUrl).searchParams.get('tabId'))
    await panel.evaluate(
      (id) =>
        new Promise<void>((resolve) => {
          const canvas = document.createElement('canvas')
          canvas.width = 200
          canvas.height = 100
          canvas.getContext('2d')!.fillRect(0, 0, 200, 100)
          canvas.toBlob((blob) => {
            const open = indexedDB.open('peekaboo')
            open.onsuccess = () => {
              const tx = open.result.transaction(['media', 'drafts'], 'readwrite')
              tx.objectStore('media').put({ id: 'int-shot', name: 'screenshot.png', mime: 'image/png', blob })
              tx.objectStore('drafts').put({
                tabId: id, title: 'Card declined at checkout', titleDirty: true, steps: '', stepsDirty: false, expected: 'Paid', actual: 'Declined',
                actualDirty: true, severity: 'high', updatedAt: Date.now(),
                attachments: [{ id: 'int-shot', kind: 'screenshot', name: 'screenshot.png', mime: 'image/png', createdAt: 1, shapes: [] }],
              })
              tx.oncomplete = () => resolve()
            }
          })
        }),
      tabId,
    )
    await panel.reload()
    await demo.locator('#cvc').fill(SECRET)
    await demo.locator('#cvc').blur()
    await expect.poll(async () => panel.getByTestId('steps').inputValue()).toContain('password')
    await panel.getByTestId('save-report').click()
    await expect(panel.getByRole('heading', { name: 'Card declined at checkout' })).toBeVisible()
  })

  test('refusing the host permission leaves the tracker unconnected', async () => {
    await panel.goto(panelUrl)
    await grant(false)
    await openSettings()
    await panel.getByTestId('connect-jira').click()
    await panel.getByTestId('connect-base').fill('https://acme.atlassian.net')
    await panel.getByTestId('connect-user').fill('qa@example.com')
    await panel.getByTestId('connect-token').fill('jira-token')
    await panel.getByTestId('connect-project').fill('APP')
    await panel.getByTestId('connect-save').click()
    await expect(panel.getByTestId('connections-status')).toContainText('needs permission')
    expect(await storage('local')).not.toContain('jira-token')
    expect(requests('GET https://acme.atlassian.net')).toHaveLength(0)
    await panel.getByTestId('connect-base').fill('http://acme.atlassian.net')
    await grant(true)
    await panel.getByTestId('connect-save').click()
    await expect(panel.getByTestId('connections-status')).toContainText('Only https://')
  })

  test('connect GitHub: token masked, kept in local storage only', async () => {
    answers.set('GET api.github.com/user', { status: 200, body: { login: 'octo-tester' } })
    await panel.goto(panelUrl)
    await grant(true)
    await openSettings()
    await panel.getByTestId('connect-github').click()
    await expect(panel.getByTestId('connect-token')).toHaveAttribute('type', 'password')
    await panel.getByTestId('connect-repo').fill('acme/app')
    await panel.getByTestId('connect-token').fill(TOKEN)
    await panel.getByTestId('connect-save').click()
    await expect(panel.getByTestId('connections-status')).toContainText('Connected as octo-tester')
    await expect(panel.getByTestId('connection-github')).toContainText('acme/app')
    expect(requests('GET https://api.github.com/user')[0].headers.authorization).toBe(`Bearer ${TOKEN}`)
    expect(await storage('local')).toContain(TOKEN)
    expect(await storage('sync')).not.toContain(TOKEN)
    expect(await panel.locator('body').innerText()).not.toContain(TOKEN)
  })

  test('send to GitHub: issue #42, evidence in a secret gist, no password and no token in the body', async () => {
    answers.set('POST api.github.com/repos/acme/app/issues', { status: 201, body: { number: 42, html_url: 'https://github.com/acme/app/issues/42' } })
    answers.set('POST api.github.com/gists', { status: 201, body: { html_url: 'https://gist.github.com/octo/abc' } })
    answers.set('POST api.github.com/repos/acme/app/issues/42/comments', { status: 201, body: { id: 1 } })
    await openReport()
    await pick('GitHub')
    await panel.getByTestId('send-create').click()
    await expect(panel.getByTestId('send-result')).toContainText('Created #42')
    await expect(panel.getByTestId('send-link')).toHaveAttribute('href', 'https://github.com/acme/app/issues/42')
    const issue = JSON.parse(requests('POST https://api.github.com/repos/acme/app/issues')[0].body) as { title: string; body: string }
    expect(issue.title).toBe('Card declined at checkout')
    expect(issue.body).toContain('## Steps to reproduce')
    expect(issue.body).toContain('password')
    const gist = JSON.parse(requests('POST https://api.github.com/gists')[0].body) as { public: boolean; files: Record<string, { content: string }> }
    expect(gist.public).toBe(false)
    expect(gist.files['report.html'].content).toContain('data:image/png;base64,')
    expect(requests('POST https://api.github.com/repos/acme/app/issues/42/comments')[0].body).toContain('https://gist.github.com/octo/abc')
    for (const item of seen) {
      expect(item.body, item.url).not.toContain(SECRET)
      expect(item.body, item.url).not.toContain(TOKEN)
      expect(item.url, item.url).not.toContain(TOKEN)
    }
  })

  test('GitHub without the gist scope still creates the issue and says what to add', async () => {
    answers.set('POST api.github.com/gists', { status: 403, body: { message: 'Resource not accessible' } })
    await openReport()
    await pick('GitHub')
    await panel.getByTestId('send-create').click()
    await expect(panel.getByTestId('send-result')).toContainText('Created #42')
    await expect(panel.getByTestId('send-result')).toContainText('gist')
    answers.set('POST api.github.com/gists', { status: 201, body: { html_url: 'https://gist.github.com/octo/abc' } })
  })

  test('send to Jira: issue key and multipart attachment with the no-check header', async () => {
    await seedConnection({
      id: 'c-jira', provider: 'jira', baseUrl: 'https://acme.atlassian.net', displayName: 'QA Bot', token: 'jira-token', user: 'qa@example.com',
      destination: { project: 'APP', issueType: 'Bug' }, createdAt: 1,
    })
    answers.set('POST acme.atlassian.net/rest/api/3/issue/APP-7/attachments', { status: 200, body: [{ id: '1' }] })
    answers.set('POST acme.atlassian.net/rest/api/3/issue', { status: 201, body: { key: 'APP-7' } })
    await openReport()
    await pick('Jira')
    await panel.getByTestId('send-create').click()
    await expect(panel.getByTestId('send-result')).toContainText('Created APP-7')
    await expect(panel.getByTestId('send-link')).toHaveAttribute('href', 'https://acme.atlassian.net/browse/APP-7')
    const create = requests('POST https://acme.atlassian.net/rest/api/3/issue')[0]
    expect(create.headers.authorization).toBe(`Basic ${Buffer.from('qa@example.com:jira-token').toString('base64')}`)
    const fields = (JSON.parse(create.body) as { fields: { project: { key: string }; priority: { name: string }; description: { type: string } } }).fields
    expect(fields.project.key).toBe('APP')
    expect(fields.priority.name).toBe('High')
    expect(fields.description.type).toBe('doc')
    const upload = requests('POST https://acme.atlassian.net/rest/api/3/issue/APP-7/attachments')[0]
    expect(upload.headers['x-atlassian-token']).toBe('no-check')
    expect(upload.headers['content-type']).toMatch(/multipart\/form-data/)
    expect(upload.body).toContain('filename="screenshot.png"')
  })

  test('outbox: a 503 can be queued; a later 401 waits for the user and is never retried on its own; then it sends once', async () => {
    answers.set('POST api.github.com/repos/acme/app/issues', { status: 503, body: { message: 'unavailable' } })
    await openReport()
    await pick('GitHub')
    await panel.getByTestId('send-create').click()
    await expect(panel.getByTestId('send-error')).toContainText('503')
    await panel.getByTestId('send-queue').click()
    await panel.getByRole('button', { name: 'Back to history' }).click()
    await openSettings()
    await expect(panel.getByTestId('outbox-count')).toHaveText('1 report waiting')

    answers.set('POST api.github.com/repos/acme/app/issues', { status: 401, body: { message: 'Bad credentials' } })
    const before = issuePosts()
    await panel.getByTestId('outbox-send-due').click() // not due yet (back-off)
    await expect(panel.getByTestId('connections-status')).toContainText('Nothing was due')
    expect(issuePosts()).toBe(before)
    await panel.getByTestId('outbox-retry').click()
    await expect(panel.getByTestId('outbox')).toContainText('rejected the token')
    const after401 = issuePosts()
    expect(after401).toBe(before + 1)
    const outbox = () =>
      panel.evaluate(
        () =>
          new Promise<{ nextAttemptAt: number; connectionId: string }[]>((resolve) => {
            const open = indexedDB.open('peekaboo')
            open.onsuccess = () => {
              const req = open.result.transaction('outbox').objectStore('outbox').getAll()
              req.onsuccess = () => resolve(req.result)
            }
          }),
      )
    expect((await outbox())[0].nextAttemptAt).toBe(Number.MAX_SAFE_INTEGER)
    expect(JSON.stringify(await outbox())).not.toContain(TOKEN)
    // The automatic path (background flush on startup / online, or "Send due now") does not loop on a 401.
    await panel.getByTestId('outbox-send-due').click()
    await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'peekaboo:flush-outbox' }))
    expect(issuePosts()).toBe(after401)

    answers.set('POST api.github.com/repos/acme/app/issues', { status: 201, body: { number: 43, html_url: 'https://github.com/acme/app/issues/43' } })
    answers.set('POST api.github.com/repos/acme/app/issues/43/comments', { status: 201, body: { id: 2 } })
    await panel.getByTestId('outbox-retry').click()
    await expect(panel.getByTestId('connections-status')).toContainText('Sent #43')
    await expect(panel.getByTestId('outbox')).toHaveCount(0)
    expect(issuePosts()).toBe(after401 + 1)
  })

  test('outbox discard removes a queued report', async () => {
    answers.set('POST api.github.com/repos/acme/app/issues', { status: 500, body: {} })
    await openReport()
    await pick('GitHub')
    await panel.getByTestId('send-create').click()
    await panel.getByTestId('send-queue').click()
    await panel.getByRole('button', { name: 'Back to history' }).click()
    await openSettings()
    await panel.getByTestId('outbox-discard').click()
    await expect(panel.getByTestId('outbox')).toHaveCount(0)
  })

  const others = [
    {
      name: 'Trello',
      connection: { id: 'c-trello', provider: 'trello', baseUrl: 'https://api.trello.com', displayName: 'Ada', token: 'trello-token', user: 'trello-key', destination: { listId: 'L1' }, createdAt: 1 },
      ok: () => {
        answers.set('POST api.trello.com/1/cards/C1/attachments', { status: 200, body: { id: 'a1' } })
        answers.set('POST api.trello.com/1/cards', { status: 200, body: { id: 'C1', idShort: 12, shortUrl: 'https://trello.com/c/C1' } })
      },
      fail: () => answers.set('POST api.trello.com/1/cards', { status: 401, body: 'invalid token' }),
      key: '#12',
      href: 'https://trello.com/c/C1',
      check: () => {
        expect(requests('POST https://api.trello.com/1/cards/C1/attachments')[0].body).toContain('filename="screenshot.png"')
        expect(JSON.parse(requests('POST https://api.trello.com/1/cards?')[0].body).idList).toBe('L1')
      },
    },
    {
      name: 'Azure DevOps',
      connection: { id: 'c-azure', provider: 'azure', baseUrl: 'https://dev.azure.com/acme', displayName: 'acme', token: 'ado-pat', destination: { project: 'Shop', type: 'Bug' }, createdAt: 1 },
      ok: () => {
        answers.set('POST dev.azure.com/acme/Shop/_apis/wit/workitems/$Bug', { status: 200, body: { id: 99, _links: { html: { href: 'https://dev.azure.com/acme/Shop/_workitems/edit/99' } } } })
        answers.set('POST dev.azure.com/acme/Shop/_apis/wit/attachments', { status: 201, body: { url: 'https://dev.azure.com/acme/_apis/wit/attachments/1' } })
        answers.set('PATCH dev.azure.com/acme/_apis/wit/workitems/99', { status: 200, body: { id: 99 } })
      },
      fail: () => answers.set('POST dev.azure.com/acme/Shop/_apis/wit/workitems/$Bug', { status: 401, body: {} }),
      key: '#99',
      href: 'https://dev.azure.com/acme/Shop/_workitems/edit/99',
      check: () => {
        const create = requests('POST https://dev.azure.com/acme/Shop/_apis/wit/workitems/$Bug')[0]
        expect(create.headers['content-type']).toContain('application/json-patch+json')
        expect(create.headers.authorization).toBe(`Basic ${Buffer.from(':ado-pat').toString('base64')}`)
        expect(requests('PATCH https://dev.azure.com/acme/_apis/wit/workitems/99')[0].body).toContain('AttachedFile')
      },
    },
    {
      name: 'Linear',
      connection: { id: 'c-linear', provider: 'linear', baseUrl: 'https://api.linear.app', displayName: 'Ada', token: 'lin_api_fake', destination: { teamId: 'T1' }, createdAt: 1 },
      ok: () => {
        answers.set('POST api.linear.app/graphql#upload', {
          status: 200,
          body: { data: { fileUpload: { success: true, uploadFile: { uploadUrl: 'https://uploads.linear.app/put/1', assetUrl: 'https://uploads.linear.app/asset/1.png', headers: [] } } } },
        })
        answers.set('PUT uploads.linear.app/put/1', { status: 200, body: {} })
        answers.set('POST api.linear.app/graphql#create', { status: 200, body: { data: { issueCreate: { success: true, issue: { identifier: 'ENG-5', url: 'https://linear.app/acme/issue/ENG-5' } } } } })
      },
      fail: () => answers.set('POST api.linear.app/graphql#upload', { status: 200, body: { errors: [{ message: 'Authentication required', extensions: { type: 'authentication error' } }] } }),
      key: 'ENG-5',
      href: 'https://linear.app/acme/issue/ENG-5',
      check: () => {
        const create = requests('POST https://api.linear.app/graphql').find((item) => item.body.includes('issueCreate'))!
        expect(create.headers.authorization).toBe('lin_api_fake')
        expect(create.body).toContain('https://uploads.linear.app/asset/1.png')
        expect(JSON.parse(create.body).variables.input.priority).toBe(2)
      },
    },
  ]

  for (const tracker of others) {
    test(`${tracker.name}: mocked happy path and a 401`, async () => {
      await seedConnection(tracker.connection)
      tracker.ok()
      await openReport()
      await pick(tracker.name)
      await panel.getByTestId('send-create').click()
      await expect(panel.getByTestId('send-result')).toContainText(`Created ${tracker.key}`)
      await expect(panel.getByTestId('send-link')).toHaveAttribute('href', tracker.href)
      tracker.check()
      tracker.fail()
      await panel.getByTestId('send-create').click()
      await expect(panel.getByTestId('send-error')).toContainText('rejected')
      await expect(panel.getByTestId('send-queue')).toHaveCount(0) // a 401 is never queued
    })
  }

  test('History: a saved report exports as HTML too', async () => {
    await openReport()
    const download = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Export HTML' }).click()
    const file = path.join(profile, 'saved.html')
    await (await download).saveAs(file)
    const html = fs.readFileSync(file, 'utf8')
    expect(html).toContain('Card declined at checkout')
    expect(html).toContain('data:image/png;base64,')
    expect(html).not.toContain(SECRET)
  })

  test('exports and saved reports never contain a token; disconnect deletes it', async () => {
    await openReport()
    const download = panel.waitForEvent('download')
    await panel.getByRole('button', { name: 'Download ZIP' }).click()
    const zipPath = path.join(profile, 'int.zip')
    await (await download).saveAs(zipPath)
    for (const [name, bytes] of Object.entries(unzipSync(fs.readFileSync(zipPath)))) {
      const text = strFromU8(bytes)
      for (const token of [TOKEN, 'jira-token', 'trello-token', 'ado-pat', 'lin_api_fake']) expect(text, name).not.toContain(token)
    }
    const reports = await panel.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const open = indexedDB.open('peekaboo')
          open.onsuccess = () => {
            const req = open.result.transaction('reports').objectStore('reports').getAll()
            req.onsuccess = () => resolve(JSON.stringify(req.result))
          }
        }),
    )
    expect(reports).not.toContain(TOKEN)
    expect(await storage('sync')).not.toContain('jira-token')
    await panel.goto(panelUrl)
    await openSettings()
    await panel.getByTestId('disconnect-github').click()
    await expect(panel.getByTestId('connections-status')).toContainText('token was deleted')
    expect(await storage('local')).not.toContain(TOKEN)
    expect(await storage('local')).toContain('jira-token')
  })
})
