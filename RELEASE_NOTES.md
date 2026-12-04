# Release notes

## 2.2.0

**Send it where the team works**
- Optional send to **GitHub Issues, Jira Cloud, Trello, Azure DevOps and Linear** from a saved report (History, Send to…). Connect in Settings, Connections: Test and connect, Disconnect. Tokens live only in `chrome.storage.local` and go only to that tracker.
- GitHub: evidence (HTML report with inlined screenshots, plus Markdown) goes into a secret gist linked from an issue comment; a token without the gist scope still creates the issue and says so.
- Jira: priority from severity (falls back when the project has no such priority), attachments with `X-Atlassian-Token: no-check`. Azure DevOps: severity field with fallback, attachments as AttachedFile relations. Trello: card plus attachments with your own key. Linear: files uploaded and linked.
- Outbox: offline, 429 and 5xx sends can be queued; back-off with `Retry-After`; retried on browser start, coming back online, or Retry. 401 / 403 / 404 wait for the user and never loop. Discard removes a queued send.
- Tracker hosts are `optional_host_permissions`, requested when you connect. Self-hosted / custom origins must be `https://`.
- Export HTML from History (saved reports).
- Launch kit: CI workflow (`.github/workflows/ci.yml`), Pages workflow and `site/` (landing + privacy page from `PRIVACY.md`), `docs/store/` listing copy, permission justifications, 5 screenshots 1280x800 and a 440x280 promo tile (`scripts/store-shots.mjs`), demo video shot list.

## 2.1.0

- Report templates with custom fields, URL patterns, JSON import/export; the default matches the 1.x Markdown.
- Staging / production banner from URL patterns (shadow-DOM ribbon, label in reports).
- Single self-contained HTML export.
- Opt-in "last seconds" buffer (15 / 30 / 60 s) for steps and logs.
- Settings, templates and banner rules sync through Chrome sync (can be turned off); tokens and reports never sync.

## 2.0.0

- Keyboard quick capture with the panel closed (Alt+Shift+S / F / R), badge feedback, offscreen recorder.
- Annotation: solid redact, numbered markers, text box, crop with Reset, undo and redo.
- Environment: zoom, locale, color scheme, cookie / storage key **names** (never values).
- PDF: only the status badge is colored; Hindi font loaded only when needed.
- Internal: settings module, IndexedDB v2 (keeps 1.x data), message types, shared recorder.

## 1.0.0

First release: screenshots, full page, tab recording, annotation, console and network capture, steps with password masking, Markdown / PDF / ZIP export, history.
