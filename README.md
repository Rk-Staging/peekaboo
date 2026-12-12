# Peekaboo

Peekaboo is a free, open-source (MIT) Chrome extension for software testers. Capture a bug on any site, annotate the screenshot, and export a report without an account. Screenshots, recordings, console logs, network metadata, and the report itself stay in IndexedDB on the device.

It is a local-first alternative to paid bug-reporting extensions.

## Features

- Visible-tab screenshot and full-page screenshot (stitched, with fixed bars hidden on later slices)
- Tab recording to WebM, up to 30 or 60 seconds, or a rolling mode that keeps the latest clip
- Console logs, `window` errors, and unhandled rejections from a main-world hook
- `fetch` and `XMLHttpRequest` metadata: method, URL, status, duration, and a failed flag for 4xx/5xx and network errors
- Browser, OS, viewport, zoom, locale, color scheme, and URL details, plus the **names** (never values) of cookies, localStorage and sessionStorage keys
- Report templates: custom fields (text, select, number, URL, date; required or optional), your own Markdown layout with `{{placeholders}}`, a template per URL pattern, import and export as JSON. Templates only substitute text, they never run code.
- Environment banners: a colored ribbon (for example red Production, amber Staging) on pages that match your URL patterns. The label goes into the report. The ribbon stays visible in screenshots on purpose.
- Export HTML: one self-contained file that opens offline, with screenshots and recordings up to 8 MiB each inlined. Use Download ZIP for larger recordings and separate JSON logs.
- Optional "last seconds" buffer (off by default): one click fills the steps and narrows the console and network lists to the last 15, 30 or 60 seconds. Steps and logs only, not video.
- Settings sync: templates, banner rules and settings follow you across your Chrome profiles through Chrome sync (can be turned off). Reports, screenshots, recordings and tokens are never synced.
- Annotation: pen, arrow, box, blur, solid redact, numbered markers, text and text boxes, crop, undo and redo
- Keyboard quick capture (works with the side panel closed): **Alt+Shift+S** screenshot, **Alt+Shift+F** full page, **Alt+Shift+V** start or stop recording. A badge on the toolbar icon shows OK or ! when it finishes. Change keys at `chrome://extensions/shortcuts`. The capture is waiting on the tab's draft when you open Peekaboo.
- Numbered steps from clicks, edits, and navigation. Passwords, card-like fields, emails, user names and phone numbers are masked
- Report fields: title, steps, expected, actual, and a single severity (Low, Medium, High, Critical)
- Copy Markdown, export PDF (Hindi text included), export a single HTML file, download a ZIP (report, JSON logs, screenshots, video), from the form or from History
- Optional: send a saved report to **GitHub Issues, Jira Cloud, Trello, Azure DevOps or Linear** with your own token (Settings, Connections). Offline or rate-limited sends can be queued and retried. Tokens stay in this browser and only go to that tracker
- History of saved reports with delete
- No server, no account, no telemetry

## Install from source

Requirements: Node.js 20+, Google Chrome 116+.

```bash
npm install
npm run build
```

`npm run build` typechecks, writes the unpacked extension to `dist/`, and creates `release/peekaboo-2.2.2.zip` for the Chrome Web Store. The zip has `manifest.json` at its root.

### Load unpacked

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the `dist` folder (or the folder you get by unzipping `release/peekaboo-2.2.2.zip`).
4. Pin Peekaboo. Click the toolbar icon, or press **Alt+Shift+K** if Chrome accepted the shortcut (`chrome://extensions/shortcuts`).
5. Refresh any tab that was already open. The capture hook installs at document start, so it only sees a page that loaded after the extension did. On a tab you cannot refresh, use **Start capturing** in the panel (logs from before that moment are already gone).

Open the side panel beside the page you are testing. Capture, annotate, then **Save report**, **Copy Markdown**, **Export PDF**, **Export HTML**, or **Download ZIP**. To file it on a tracker, connect one under **Settings, Connections**, open the saved report in **History** and use **Send to…**.

### Connecting a tracker

| Tracker | What you enter | Where the token comes from |
| --- | --- | --- |
| GitHub Issues | `owner/repo` and a fine-grained token | GitHub, Settings, Developer settings. Issues: read and write. Add the `gist` permission to attach screenshots as a secret gist. |
| Jira Cloud | `https://<site>.atlassian.net`, account email, API token, project key, issue type | id.atlassian.com, Security, API tokens |
| Trello | your API key, token, list id | trello.com/power-ups/admin (your own key; Peekaboo ships none) |
| Azure DevOps | `https://dev.azure.com/<org>`, project, work item type, PAT | User settings, Personal access tokens. Work Items: read and write |
| Linear | team id, personal API key | Settings, Security and access |

**Test and connect** checks the token before it is saved. **Disconnect** deletes it.

## Develop

```bash
npm run dev
npm run demo
```

Keep `npm run dev` running and load `dist/` unpacked. The demo checkout is at [http://127.0.0.1:8731/checkout](http://127.0.0.1:8731/checkout). It logs a payment error and calls two failing endpoints so you can see console and network capture.

```bash
npm test
```

Playwright launches Chromium with the built extension, opens the demo page, and checks that the panel opens, console and network capture show up, password values stay out of the steps, and the Markdown export contains the report. Install the test browser once with `npx playwright install chromium`. Current branded Chrome builds ignore `--load-extension`; loading unpacked from `chrome://extensions` in your normal Chrome profile is unchanged.

## Permissions

| Permission | Why |
| --- | --- |
| Host access to `http://*/*`, `https://*/*` | The capture hook runs at document start on the site you test. Its data stays on the device. |
| `sidePanel`, `activeTab`, `scripting`, `tabCapture` | The panel, capturing and recording the tab, starting capture on already-open tabs. |
| `storage`, `unlimitedStorage` | Settings, templates, banner rules, connections; local screenshots and videos. |
| `offscreen` | Recording with the shortcut while the panel is closed. |
| `commands` | Keyboard shortcuts. |
| Optional `<all_urls>` | Asked only when you screenshot a tab where you did not click the icon. |
| Optional tracker hosts (GitHub, Atlassian, Trello, Azure DevOps, Linear) | Asked only when you connect that tracker. |

No remote code, no analytics. Details, including exactly what a tracker receives and what settings sync carries, are in [PRIVACY.md](PRIVACY.md).

## Roadmap

Phase 2 (2.0 to 2.2) shipped trackers, templates, banners, HTML export, shortcuts and settings sync. See [RELEASE_NOTES.md](RELEASE_NOTES.md).

**Next (V3)**

- Optional summaries using your own API key or a local Ollama server
- Export the recorded steps as Playwright, Selenium, or Cypress scripts in TypeScript, Java, or Python

## Limits

- Recording is the current tab, not an arbitrary desktop window. Rolling mode keeps whole clips (up to the length you set), not a frame-accurate trim of the last seconds.
- Full-page capture scrolls the page, skips very tall pages after about a dozen viewports, and only covers the visible width.
- Annotations apply to screenshots. Video is attached as-is.
- A recording started from the panel needs the panel to stay open; the Alt+Shift+V shortcut records with the panel closed.
- Tracker sends were tested against mocked APIs. GitHub attachments go through a secret gist, not native attachments.

## License

MIT. See [LICENSE](LICENSE).
