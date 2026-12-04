import { pullFromSync } from '../lib/settings'
import { ensureOffscreen, onRecordFinished, runQuickCommand } from './quick'

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined)

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined)
  void injectIntoOpenTabs()
})

// Tabs opened before install or update have no hook. Start capture there now.
// Both scripts guard against running twice. Errors-before-install are not recoverable.
async function injectIntoOpenTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })
  await Promise.all(
    tabs.map((tab) => (tab.id == null || tab.discarded ? undefined : injectCapture(tab.id).catch(() => undefined))),
  )
}

type ContentScript = {
  js?: string[]
  world?: string
}

async function injectCapture(tabId: number): Promise<void> {
  const manifest = chrome.runtime.getManifest()
  const scripts = (manifest.content_scripts ?? []) as ContentScript[]
  for (const script of scripts) {
    if (!script.js?.length) continue
    await chrome.scripting.executeScript({
      target: { tabId },
      files: script.js,
      world: script.world === 'MAIN' ? 'MAIN' : 'ISOLATED',
    })
  }
}

// Settings follow the user across Chrome profiles (see lib/settings.ts). Sync wins over the local copy.
void pullFromSync()
chrome.runtime.onStartup.addListener(() => void pullFromSync())
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'sync') void pullFromSync()
})

chrome.commands.onCommand.addListener((command) => {
  void runQuickCommand(command)
})

// Test hook: Playwright cannot press Chrome's global shortcuts, so it calls the same handler here.
Object.assign(globalThis, { __peekaboo: { runQuickCommand, ensureOffscreen } })

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const msg = message as { type?: string; tabId?: number }
  if (msg.type === 'peekaboo:record-finished') {
    void onRecordFinished(message as Parameters<typeof onRecordFinished>[0])
    return undefined
  }
  if (msg.type !== 'peekaboo:inject' || typeof msg.tabId !== 'number') return undefined
  injectCapture(msg.tabId)
    .then(() => sendResponse({ ok: true }))
    .catch((error: unknown) => {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Could not start capture' })
    })
  return true
})
