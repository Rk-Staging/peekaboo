# Privacy

Peekaboo is local-first. A bug report is assembled in your browser and stored on your device. The extension does not include an account, a backend, or telemetry.

## What stays on the device

- Screenshots, full-page captures, and tab recordings
- Annotation marks, including blur/redact regions
- Console messages, uncaught errors, and unhandled promise rejections
- Network metadata: method, URL, status, duration, and whether the response was 4xx/5xx or failed
- Click, input, and navigation steps
- The report fields you type (title, steps, expected, actual, severity)
- Saved reports and the current draft, in IndexedDB for this extension
- Recording preferences, report templates and banner rules, in `chrome.storage.local`
- Environment details: zoom, locale, color scheme, and the **names only** of cookies (the ones JavaScript can see; HttpOnly cookies are not listed), `localStorage` keys and `sessionStorage` keys. Values are never read.

## Settings sync

If you are signed in to Chrome with sync on, Peekaboo copies three small settings items to `chrome.storage.sync`: your recording and buffer settings, your report templates, and your banner rules. Chrome carries them to your other Chrome profiles; Peekaboo has no server. Reports, screenshots, recordings, drafts, logs and any tracker token are **never** synced, and Peekaboo refuses to sync any value that looks like a token or password. Turn this off with **Sync settings across my Chrome profiles** in Settings. If sync is off or unavailable, everything keeps working locally.

## Last-seconds buffer

Off by default. When on, Peekaboo keeps up to 100 steps per tab (60 when off) in the page's memory; console and network stay capped at 200 entries each, 4,000 characters per console message, and the hidden buffer at about 512 KB (oldest dropped first). Nothing is written to disk until you save a report, and nothing new is collected: the same masked steps and redacted URLs, filtered by time.

## Sending to your tracker (optional)

Peekaboo can send a saved report to GitHub Issues, Jira Cloud, Trello, Azure DevOps or Linear. This is off until you connect a tracker in **Settings, Connections**, and nothing is sent until you press **Create** on a saved report (or **Retry** on a queued one).

- **Your token stays on this device.** It is stored in `chrome.storage.local` under `peekaboo.connections`, is read only by the integration code, and only goes to the tracker it belongs to, in that tracker's `Authorization` header (Trello: as the `key` and `token` query parameters its API requires). It is never written to a report, an export (Markdown, PDF, HTML, ZIP), a log line, the queue, or `chrome.storage.sync`.
- **What the tracker receives:** the report title, a description built from your template (steps, expected, actual, severity, page URL, environment details, console and network lines), and the attachments you leave ticked (screenshots on by default, the recording off by default).
- **GitHub:** GitHub has no issue-attachment API for personal tokens, so the screenshots go into a **secret gist** (`report.html` with the images inlined, and `report.md`) in your account, and the issue gets a comment with its link. Secret gists are unlisted, not private: anyone with the link can open them. Nothing is committed to your repository.
- **Linear:** files are uploaded to Linear's own file storage and linked in the issue.
- **Queue:** if the tracker cannot be reached (offline, 429, 5xx), you can queue the send. The queue keeps only the report id, the connection id and the last error (no token, no report copy) in IndexedDB, and retries with back-off when the browser starts or comes back online, or when you press Retry. A rejected token (401), a missing permission (403) or a wrong project (404) is never retried on its own.
- **Disconnect** in Settings deletes the token at once. Removing the extension deletes all connections.

## Environment banner

The ribbon is drawn by the content script inside a shadow element (`#peekaboo-env-banner`) on pages that match your rules. It does not block clicks and sends nothing anywhere.

Copy, PDF, ZIP, and HTML actions download files to your computer. They do not upload those files.

## What is not collected

- No request or response bodies
- No cookie, localStorage or sessionStorage values (key names only), and no page passwords
- No analytics, crash reports, or remote fonts
- No calls to a Peekaboo server, because there isn't one

Password fields, hidden fields, and inputs that look like card numbers or card security codes are recorded as "Entered a password in …" without the value. Email, user name / login and phone fields (by type, autocomplete, name, id or label), and any typed value that looks like an email address, are recorded the same way: "Entered an email in …", "Entered a user name in …", "Entered a phone number in …". Query parameters whose names look like tokens, passwords, secrets, or session ids are stored as `REDACTED`. Usernames and passwords embedded in a URL are removed. For known analytics, ads and session-replay hosts (Google Analytics and Tag Manager, DoubleClick, Facebook, Hotjar, Segment, Mixpanel, Amplitude, Clarity and similar), the whole query string is dropped and only the path is kept, because those parameters identify the visitor.

## What is visible on the page

On http and https pages, Peekaboo adds a hidden element (`#peekaboo-buffer`) that holds the console and network buffer so the side panel can read it. That element is not submitted anywhere. Page scripts share the JavaScript environment with the capture hook, which is required to see the page's own `console`, `fetch`, and `XMLHttpRequest` calls.

## Permissions

| Permission | Why |
| --- | --- |
| Host access to `http://*/*` and `https://*/*` | The capture hook has to be present when the page loads, on whatever site you are testing. |
| `sidePanel` | The reporter UI lives next to the page. |
| `activeTab` | Read and capture the tab you invoked Peekaboo on. |
| Optional access to all sites (`<all_urls>`) | Not granted at install. Only if you press Screenshot or Full page on a tab where you did not click the Peekaboo icon, Chrome asks once. If you say no, nothing changes, and clicking the icon on that tab works as before. You can remove it in `chrome://extensions`. Nothing is sent anywhere. |
| `scripting` | Start capture on a tab that was already open when the extension was installed. |
| `tabCapture` | Record that tab to a short WebM file. If you did not click the Peekaboo icon on that tab, Chrome's own tab picker is used instead. No new permission is needed. |
| `offscreen` | Lets the recording shortcut (Alt+Shift+V) record the current tab while the side panel is closed. The recorder page is closed again when the recording ends. It does not read page content and sends nothing anywhere. |
| `storage` | Remember recording length and whether to keep only the latest clip, and, for a few seconds, a note when a keyboard shortcut could not finish (session storage). |
| Optional tracker hosts: `https://api.github.com/*`, `https://uploads.github.com/*`, `https://*.atlassian.net/*`, `https://api.trello.com/*`, `https://dev.azure.com/*`, `https://*.visualstudio.com/*`, `https://api.linear.app/*`, `https://uploads.linear.app/*` | Not granted at install. Asked only when you connect that tracker; refusing it leaves the tracker unconnected. For a self-hosted Jira or a custom Azure DevOps address, Peekaboo asks for exactly the `https://` origin you typed (`http://` is refused). Chrome may not show a prompt because the host access above already covers `https` sites; the optional entries make the purpose explicit. |
| `commands` (keyboard shortcuts) | Alt+Shift+K opens the panel; Alt+Shift+S, F and V capture onto the tab's draft. Shortcuts do nothing on `chrome://` pages and can be changed at `chrome://extensions/shortcuts`. |
| `unlimitedStorage` | Screenshots and short recordings can exceed the default extension quota. They still never leave the device. |

Removing the extension deletes its IndexedDB database (reports, media, drafts, queue) and extension storage (settings, templates, banners, connections and tokens). Settings already copied to Chrome sync stay in your Google account until you clear them there or turn sync off for extensions.
