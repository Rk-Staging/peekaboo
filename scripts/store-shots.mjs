// Makes the Chrome Web Store images from the real UI: 5 screenshots at 1280x800 and a 440x280 promo tile.
// Usage: npm run build && node scripts/store-shots.mjs   (on Linux CI: xvfb-run -a node scripts/store-shots.mjs)
// Trackers are mocked with context.route; nothing is sent anywhere.
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = process.cwd()
const ext = path.join(root, 'dist')
const out = path.join(root, 'docs', 'store')
const demoUrl = 'http://127.0.0.1:8731/checkout'
fs.mkdirSync(out, { recursive: true })

async function waitForDemo() {
  for (let i = 0; i < 50; i += 1) {
    try {
      if ((await fetch(demoUrl)).ok) return null
    } catch {
      /* not up yet */
    }
    if (i === 0) {
      const server = spawn(process.execPath, ['demo/server.mjs'], { stdio: 'ignore' })
      await new Promise((resolve) => setTimeout(resolve, 300))
      var started = server
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return started ?? null
}

const server = await waitForDemo()
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'peekaboo-store-'))
const context = await chromium.launchPersistentContext(profile, {
  headless: false,
  viewport: { width: 860, height: 800 },
  args: ['--no-sandbox', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
})
await context.route('https://api.github.com/**', (route) => {
  const url = route.request().url()
  const body = url.endsWith('/issues')
    ? { number: 42, html_url: 'https://github.com/acme/shop/issues/42' }
    : url.endsWith('/gists')
      ? { html_url: 'https://gist.github.com/acme/abc' }
      : { login: 'qa-tester', id: 1 }
  return route.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
})

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const id = new URL(worker.url()).host
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'))
  const demo = context.pages()[0] ?? (await context.newPage())
  await demo.goto(demoUrl)
  await demo.waitForTimeout(800)
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1:8731/*' }))[0].id)
  const panel = await context.newPage()
  await panel.setViewportSize({ width: 420, height: 800 })
  const panelUrl = `chrome-extension://${id}/${manifest.side_panel.default_path}?tabId=${tabId}`
  await panel.goto(panelUrl)
  const composer = await context.newPage()
  await composer.setViewportSize({ width: 1280, height: 800 })

  /** Page on the left, Peekaboo on the right, like Chrome with the side panel open. */
  async function compose(name, caption, pageShot, panelShot) {
    const page = (await pageShot).toString('base64')
    const side = (await panelShot).toString('base64')
    await composer.setContent(`<!doctype html><html><body style="margin:0;width:1280px;height:800px;display:flex;background:#ece9f5;font-family:system-ui,sans-serif">
      <div style="position:relative;width:860px;height:800px;overflow:hidden"><img src="data:image/png;base64,${page}" style="display:block;width:860px">
        <div style="position:absolute;left:24px;bottom:24px;max-width:600px;background:rgba(36,27,56,.88);color:#fff;font-weight:800;font-size:26px;line-height:1.25;padding:14px 18px;border-radius:16px">${caption}</div></div>
      <div style="width:420px;height:800px;overflow:hidden;border-left:1px solid #d9d4e8;background:#f6f4fb"><img src="data:image/png;base64,${side}" style="display:block;width:420px"></div></body></html>`)
    await composer.screenshot({ path: path.join(out, name) })
    console.log('wrote', path.join('docs', 'store', name))
  }

  const seedShot = (shapes) =>
    panel.evaluate(
      ([tab, marks]) =>
        new Promise((resolve) => {
          const canvas = document.createElement('canvas')
          canvas.width = 860
          canvas.height = 540
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#f4f6fb'
          ctx.fillRect(0, 0, 860, 540)
          ctx.fillStyle = '#fff1f2'
          ctx.fillRect(40, 40, 780, 80)
          ctx.fillStyle = '#9f1239'
          ctx.font = '700 26px system-ui'
          ctx.fillText('Payment failed: the card was declined', 70, 90)
          ctx.fillStyle = '#1c2434'
          ctx.font = '600 20px system-ui'
          ctx.fillText('Email  ada@example.com    Token  tok_live_9f8a7b6c', 60, 200)
          ctx.fillRect(60, 260, 300, 54)
          ctx.fillStyle = '#fff'
          ctx.fillText('Try payment again', 110, 295)
          canvas.toBlob((blob) => {
            const open = indexedDB.open('peekaboo')
            open.onsuccess = () => {
              const tx = open.result.transaction(['media', 'drafts'], 'readwrite')
              tx.objectStore('media').put({ id: 'store-shot', name: 'screenshot.png', mime: 'image/png', blob })
              tx.objectStore('drafts').put({
                tabId: tab, title: 'Payment failed: the card was declined by the bank.', titleDirty: true,
                steps: '1. Opened "Checkout"\n2. Entered "ada@example.com" in "Email"\n3. Entered a password in "CVC"\n4. Clicked "Try payment again"',
                stepsDirty: true, expected: 'The order is paid', actual: 'Payment failed: the card was declined by the bank.', actualDirty: true,
                severity: 'high', updatedAt: Date.now(),
                attachments: [{ id: 'store-shot', kind: 'screenshot', name: 'screenshot.png', mime: 'image/png', createdAt: 1, shapes: marks }],
              })
              tx.oncomplete = () => resolve()
            }
          })
        }),
      [tabId, shapes],
    )

  // 1. The side panel on a failing checkout: console and network.
  await panel.reload()
  await panel.getByTestId('console-card').click()
  await panel.getByTestId('network-card').click()
  await panel.waitForTimeout(500)
  await compose('screenshot-1-capture.png', 'Console errors, failed calls and steps, captured as you test', demo.screenshot(), panel.screenshot())

  // 2. Annotation: redact a token, numbered markers, an arrow.
  await seedShot([
    { type: 'redact', color: '#111111', x: 0.43, y: 0.33, w: 0.34, h: 0.08 },
    { type: 'marker', n: 1, color: '#e11d48', x: 0.06, y: 0.16 },
    { type: 'marker', n: 2, color: '#e11d48', x: 0.06, y: 0.53 },
    { type: 'arrow', color: '#ff2d6a', size: 0.007, x1: 0.62, y1: 0.75, x2: 0.44, y2: 0.56 },
  ])
  await panel.reload()
  await panel.waitForTimeout(800)
  await panel.getByRole('toolbar', { name: 'Annotation tools' }).scrollIntoViewIfNeeded()
  await panel.evaluate(() => window.scrollBy(0, -60))
  await compose('screenshot-2-annotate.png', 'Blur or redact secrets, number the steps, crop, undo and redo', demo.screenshot(), panel.screenshot())

  // 3. Environment banner on a staging URL.
  await panel.evaluate(() => chrome.storage.local.set({ 'peekaboo.banners': [{ id: 's', name: 'Staging', color: '#f59e0b', pattern: '127.0.0.1:8731/*', enabled: true }] }))
  await demo.waitForTimeout(600)
  await panel.reload()
  await panel.getByTestId('browser-card').click()
  await panel.getByTestId('browser-card').scrollIntoViewIfNeeded()
  await panel.waitForTimeout(400)
  await compose('screenshot-3-banner.png', 'A clear Staging or Production ribbon, recorded in the report', demo.screenshot(), panel.screenshot())

  // 4. The self-contained HTML report, opened offline.
  const download = panel.waitForEvent('download')
  await panel.getByRole('button', { name: 'Export HTML' }).click()
  const htmlFile = path.join(profile, 'report.html')
  await (await download).saveAs(htmlFile)
  const viewer = await context.newPage()
  await viewer.setViewportSize({ width: 860, height: 800 })
  await viewer.goto(`file:///${htmlFile.replace(/\\/g, '/')}`)
  await panel.getByRole('button', { name: 'Export HTML' }).scrollIntoViewIfNeeded()
  await compose('screenshot-4-export.png', 'One HTML file, PDF, Markdown or ZIP. Nothing is uploaded', viewer.screenshot(), panel.screenshot())
  await viewer.close()

  // 5. Send to GitHub with the user's own token (mocked here).
  await panel.evaluate(() =>
    chrome.storage.local.set({
      'peekaboo.connections': { v: 1, items: [{ id: 'gh', provider: 'github', baseUrl: 'https://api.github.com', displayName: 'qa-tester', token: 'demo', destination: { repo: 'acme/shop' }, createdAt: 1 }] },
    }),
  )
  await panel.getByTestId('save-report').click()
  await panel.getByRole('heading', { name: /card was declined/ }).first().click()
  await panel.getByTestId('send-create').click()
  await panel.getByTestId('send-result').waitFor()
  await panel.getByTestId('send-panel').scrollIntoViewIfNeeded()
  await compose('screenshot-5-send.png', 'Optional: send to GitHub, Jira, Trello, Azure DevOps or Linear', demo.screenshot(), panel.screenshot())

  // Promo tile 440x280.
  const mascot = fs.readFileSync(path.join(root, 'src', 'assets', 'icons', 'mascot.svg'), 'utf8')
  await composer.setViewportSize({ width: 440, height: 280 })
  await composer.setContent(`<!doctype html><html><body style="margin:0;width:440px;height:280px;display:flex;align-items:center;gap:18px;padding:0 30px;box-sizing:border-box;background:linear-gradient(115deg,#6d4dff 0%,#b44bff 42%,#ff5b8a 72%,#ff8a3d 100%);color:#fff;font-family:system-ui,sans-serif">
    <div style="width:120px;height:120px;flex:none">${mascot.replace('<svg', '<svg width="120" height="120"')}</div>
    <div><div style="font-size:44px;font-weight:900;letter-spacing:-.02em">Peekaboo</div><div style="font-size:19px;font-weight:700;opacity:.95">Local-first bug capture</div></div></body></html>`)
  await composer.screenshot({ path: path.join(out, 'promo-440x280.png') })
  console.log('wrote docs/store/promo-440x280.png')
} finally {
  await context.close()
  fs.rmSync(profile, { recursive: true, force: true })
  server?.kill()
}
// The persistent context can keep the event loop alive after close on Windows.
process.exit(0)
