# Peekaboo

Peekaboo is a free, open-source (MIT) Chrome extension for software testers. Capture a bug on any site, annotate the screenshot, and export a report without an account. Screenshots, recordings, console logs, network metadata, and the report itself stay in IndexedDB on the device.

It is a local-first alternative to paid bug-reporting extensions.

## Features

- Visible-tab screenshot and full-page screenshot (stitched, with fixed bars hidden on later slices)
- Tab recording to WebM, up to 30 or 60 seconds, or a rolling mode that keeps the latest clip
- Annotation on screenshots: pen, arrow, rectangle, blur/redact, text, and undo
- Console logs, `window` errors, and unhandled rejections from a main-world hook
- `fetch` and `XMLHttpRequest` metadata: method, URL, status, duration, and a failed flag for 4xx/5xx and network errors
- Browser, OS, viewport, zoom, locale, color scheme, and URL details, plus the **names** (never values) of cookies, localStorage and sessionStorage keys
- Report templates: custom fields (text, select, number, URL, date; required or optional), your own Markdown layout with `{{placeholders}}`, a template per URL pattern, import and export as JSON. Templates only substitute text, they never run code.
- Environment banners: a colored ribbon (for example red Production, amber Staging) on pages that match your URL patterns. The label goes into the report. The ribbon stays visible in screenshots on purpose.
- Export HTML: one self-contained file with screenshots inlined, no external assets, opens offline in any browser.
- Optional "last seconds" buffer (off by default): one click fills the steps and narrows the console and network lists to the last 15, 30 or 60 seconds. Steps and logs only, not video.
- Settings sync: templates, banner rules and settings follow you across your Chrome profiles through Chrome sync (can be turned off). Reports, screenshots, recordings and tokens are never synced.
- Annotation: pen, arrow, box, blur, solid redact, numbered markers, text and text boxes, crop, undo and redo
- Keyboard quick capture (works with the side panel closed): **Alt+Shift+S** screenshot, **Alt+Shift+F** full page, **Alt+Shift+R** start or stop recording. A badge on the toolbar icon shows OK or ! when it finishes. Change keys at `chrome://extensions/shortcuts`. The capture is waiting on the tab's draft when you open Peekaboo.
- Numbered steps from clicks, edits, and navigation. Passwords and card-like fields are masked
- Report fields: title, steps, expected, actual, and a single severity (Low, Medium, High, Critical)
- Copy Markdown, export PDF, download a ZIP (report, JSON logs, screenshots, video)
- History of saved reports with delete
- No server, no account, no telemetry

## Install from source

Requirements: Node.js 20+, Google Chrome 116+.

```bash
npm install
npm run build
```

`npm run build` typechecks, writes the unpacked extension to `dist/`, and creates `release/peekaboo-2.1.0.zip` for the Chrome Web Store. The zip has `manifest.json` at its root.

### Load unpacked

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the `dist` folder (or the folder you get by unzipping `release/peekaboo-2.1.0.zip`).
4. Pin Peekaboo. Click the toolbar icon, or press **Alt+Shift+B** if Chrome accepted the shortcut (`chrome://extensions/shortcuts`).
5. Refresh any tab that was already open. The capture hook installs at document start, so it only sees a page that loaded after the extension did. On a tab you cannot refresh, use **Start capturing** in the panel (logs from before that moment are already gone).

Open the side panel beside the page you are testing. Capture, annotate, then **Save report**, **Copy Markdown**, **Export PDF**, or **Download ZIP**.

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

Peekaboo asks for host access on `http` and `https` pages because the hook has to run at document start on the site you are testing. Data from that hook is not sent off the device. The other permissions are `sidePanel`, `activeTab`, `scripting`, `tabCapture`, `storage`, and `unlimitedStorage` (local screenshots and short videos), and `offscreen` (records the tab when you use the recording shortcut with the side panel closed; it holds no page access of its own). Each one is explained in [PRIVACY.md](PRIVACY.md). Peekaboo also lists `<all_urls>` as an **optional** permission. It is not granted at install. Chrome asks for it only when you take a screenshot of a tab where you did not click the Peekaboo icon, and you can say no.

## Roadmap

**V2**

- Send a report to Jira, GitHub, or Trello
- Custom report templates
- A staging/production banner for URL patterns you define

**V3**

- Optional summaries using your own API key or a local Ollama server
- Export the recorded steps as Playwright, Selenium, or Cypress scripts in TypeScript, Java, or Python

## Limits in v1

- Recording is the current tab, not an arbitrary desktop window. Rolling mode keeps whole clips (up to the length you set), not a frame-accurate trim of the last seconds.
- Full-page capture scrolls the page, skips very tall pages after about a dozen viewports, and only covers the visible width.
- Annotations apply to screenshots. Video is attached as-is.
- The side panel has to stay open while a recording is in progress.

## License

MIT. See [LICENSE](LICENSE).
