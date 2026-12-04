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

## Environment banner

The ribbon is drawn by the content script inside a shadow element (`#peekaboo-env-banner`) on pages that match your rules. It does not block clicks and sends nothing anywhere.

Copy, PDF, ZIP, and HTML actions download files to your computer. They do not upload those files.

## What is not collected

- No request or response bodies
- No cookie, localStorage or sessionStorage values (key names only), and no page passwords
- No analytics, crash reports, or remote fonts
- No calls to a Peekaboo server, because there isn't one

Password fields, hidden fields, and inputs that look like card numbers or card security codes are recorded as "Entered a password in …" without the value. Query parameters whose names look like tokens, passwords, secrets, or session ids are stored as `REDACTED`. Usernames and passwords embedded in a URL are removed.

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
| `offscreen` | Lets the recording shortcut (Alt+Shift+R) record the current tab while the side panel is closed. The recorder page is closed again when the recording ends. It does not read page content and sends nothing anywhere. |
| `storage` | Remember recording length and whether to keep only the latest clip, and, for a few seconds, a note when a keyboard shortcut could not finish (session storage). |
| `unlimitedStorage` | Screenshots and short recordings can exceed the default extension quota. They still never leave the device. |

Removing the extension deletes its IndexedDB database and extension storage.
