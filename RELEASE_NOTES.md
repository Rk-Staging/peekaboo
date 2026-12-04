# Release notes

## 2.2.2

- Text box and Text tools work in real Chrome: a click or drag opens a box that takes focus, Enter adds it, Esc cancels, clicking away adds it, and the box grows to show every wrapped line (also in the PDF, ZIP and HTML image).
- Reset crop still works after the panel is closed and reopened.
- Settings lists Alt+Shift+K (Open Peekaboo) with the other shortcuts.
- Steps: no "Navigated to" right after "Opened" for the same page. Later moves read like `Navigated to "Zero Touch" (#/zero-touch-...)`; the full URL stays in the report's URL field.
- Steps: typing into the same field again within one form fill keeps one "Entered ..." step for it (the last); a click or navigation starts a new fill.
- Save report keeps exactly what is on the form. The panel no longer carries the last tab's page data onto a tab with none (a PDF, a new tab), and Save on such an empty tab says so instead of storing "Untitled bug".
- Store images remade for 2.2.2.

## 2.2.1

Fixes from a real staging test and the 2.0 test pass.
- Privacy: emails, user names / logins and phone numbers are no longer kept in steps ("Entered an email in Email"), nor any typed value that looks like an email.
- Privacy: analytics and ad beacon URLs (Google Analytics, Tag Manager, DoubleClick, Facebook, Hotjar, Segment and others) lose their identifying query string; the path stays.
- The default title and Actual come from the first failed network call, else an uncaught error from the page's own scripts, else an unhandled rejection. Warnings and library logs are never used; with nothing failed the title stays empty with a hint.
- One edit no longer gives two identical "Entered" steps.
- A field with no label is named by placeholder, aria-label, name, title, id, then a short hint such as `input[type=search].q-box` (was "input").
- The console and network cards say "Latest 30 of N, all rows are in the export", with Show all.
- Shortcuts: open is now **Alt+Shift+K** and record is **Alt+Shift+V**. Chrome had dropped Alt+Shift+B and Alt+Shift+R because it already used them. Settings shows "Not set, set it in chrome://extensions/shortcuts" for any key Chrome did not assign.
- A toast says "Chrome is asking for permission" while the screenshot permission prompt is open.
- Enter applies a crop like the check button.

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
