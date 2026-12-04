import { defineManifest } from '@crxjs/vite-plugin'

export default defineManifest({
  manifest_version: 3,
  name: 'Peekaboo',
  version: '2.2.2',
  minimum_chrome_version: '116',
  description:
    'Capture a bug on any page: screenshot, recording, console, network, and a local report. Nothing leaves your device.',
  icons: {
    16: 'src/assets/icons/icon16.png',
    32: 'src/assets/icons/icon32.png',
    48: 'src/assets/icons/icon48.png',
    128: 'src/assets/icons/icon128.png',
  },
  action: {
    default_title: 'Open Peekaboo',
    default_icon: {
      16: 'src/assets/icons/icon16.png',
      32: 'src/assets/icons/icon32.png',
      48: 'src/assets/icons/icon48.png',
    },
  },
  side_panel: {
    default_path: 'src/sidepanel/index.html',
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  permissions: [
    'sidePanel',
    'activeTab',
    'scripting',
    'tabCapture',
    'storage',
    'unlimitedStorage',
    'offscreen',
  ],
  host_permissions: ['http://*/*', 'https://*/*'],
  // Asked only when Chrome refuses a screenshot on a tab where the icon was not clicked.
  // Tracker APIs, asked for only when the user connects that tracker (Settings, Connections).
  // A self-hosted Jira or custom Azure DevOps origin is requested at runtime for the exact origin typed.
  optional_host_permissions: [
    '<all_urls>',
    'https://api.github.com/*',
    'https://uploads.github.com/*',
    'https://*.atlassian.net/*',
    'https://api.trello.com/*',
    'https://dev.azure.com/*',
    'https://*.visualstudio.com/*',
    'https://api.linear.app/*',
    'https://uploads.linear.app/*',
  ],
  content_scripts: [
    {
      matches: ['http://*/*', 'https://*/*'],
      js: ['src/content/index.iife.ts'],
      run_at: 'document_start',
    },
    {
      matches: ['http://*/*', 'https://*/*'],
      js: ['src/injected/hook.iife.ts'],
      run_at: 'document_start',
      world: 'MAIN',
    },
  ],
  commands: {
    _execute_action: {
      suggested_key: {
        default: 'Alt+Shift+K',
        mac: 'Alt+Shift+K',
      },
      description: 'Open Peekaboo',
    },
    'peekaboo-screenshot': {
      suggested_key: { default: 'Alt+Shift+S', mac: 'Alt+Shift+S' },
      description: 'Screenshot to this tab\'s draft',
    },
    'peekaboo-fullpage': {
      suggested_key: { default: 'Alt+Shift+F', mac: 'Alt+Shift+F' },
      description: 'Full-page capture to this tab\'s draft',
    },
    'peekaboo-record': {
      suggested_key: { default: 'Alt+Shift+V', mac: 'Alt+Shift+V' },
      description: 'Start or stop recording this tab',
    },
  },
})
