---
inclusion: always
---

# Peekaboo — Phase 2 Plan (Kiro spec / steering doc)

> Use this file as the single source of truth for Phase 2. Read sections 0–3 before writing code. Execute the checklist in section 7 in order. Do not start Phase 3 work from this document.

**Product:** Peekaboo — a free, open-source (MIT), local-first Chrome MV3 bug-capture extension. Generic for any website. Purple-to-orange gradient, bug mascot, Nunito. Alternative to Jam, Marker.io, BugHerd, Usersnap and Bird Eats Bug.

**Stack (do not change):** TypeScript, Preact 11, Vite 6, `@crxjs/vite-plugin`, Tailwind 4, Playwright, IndexedDB. No React, no backend, no telemetry, no Rust/WASM unless a later phase needs video compression.

**Work in the owner's current Peekaboo repo** (the local tree with 17 tests and the V1 fixes listed in section 1). The older `/workspace/peekaboo` snapshot (2026-12-02, 4 tests, Helvetica-only PDF) is a useful map of module names, not the source of truth for what is already done.

---

## 0. Principles (do not break)

1. **Local-first.** No Peekaboo server, account, or telemetry. Reports live in IndexedDB. The only network Peekaboo may make is an *opt-in* call to the user's own tracker (Jira, GitHub Issues, Trello, Azure DevOps, Linear) with the user's own token.
2. **Tokens never leave the device except to that one service.** Store tokens in `chrome.storage.local` only — never in `chrome.storage.sync`, never in a report, Markdown, PDF, ZIP, HTML export, console log, or test artifact.
3. **Passwords and secrets stay out of reports.** Keep (and extend) the Playwright check that a typed password or card-like value never appears in steps, console, network URLs, or any export. The hook already redacts token-like query params and URL credentials; do not regress that.
4. **Generic.** No company- or product-specific wording. Works on any `http`/`https` page.
5. **Ask for powerful permissions at runtime.** Tracker hosts go in `optional_host_permissions` and are requested with `chrome.permissions.request` when the user connects that tracker. Do not add them to required `host_permissions`.
6. **Every new permission** is documented in `README.md` and `PRIVACY.md` in the same change.
7. **Keep the zip small.** Lazy-load heavy code (PDF, ZIP, HTML export, integration clients, fonts). English PDFs must not pay the Hindi font cost.
8. **Conventional commits.** `npm run build` and the Playwright suite must pass before a milestone is called done.

---

## 1. Current V1 state

### 1.1 What the owner already has (newer than the Dec 2 workspace snapshot)

Treat all of the following as **done**. Do not rebuild them. Do confirm they still pass after your changes.

| Area | Status |
| --- | --- |
| Recording | Works on any tab without freezing the page |
| Screenshot | Works on every tab; prompts for permission when needed |
| Full-page capture | Stitched in slices with sharp text |
| PDF | Hindi text renders (embedded font about 785 KB). Status colors (200 green, failed red, canceled grey) were still in progress — finish this as a Phase 2 carry-over, section 2 |
| Console | Messages kept up to 4,000 characters (was 400) |
| Network | HTTP 200 is not marked failed; the failure reason is shown when a call actually fails |
| Already-open tabs | Capture works without a refresh (service worker inject path) |
| Housekeeping | New report, Delete, and Delete all |
| Secrets | Passwords never appear in a report |
| Tests | 17 Playwright tests (up from 4) |
| Research | Competitor list and top ideas already collected |

### 1.2 Architecture to extend (real modules)

Four runtime pieces, unchanged:

| Piece | File(s) | Role |
| --- | --- | --- |
| Service worker | `src/background/index.ts` | Opens the side panel on toolbar click (`chrome.sidePanel.setPanelBehavior`). Handles `peekaboo:inject` by running both content-script files into an already-open tab via `chrome.scripting.executeScript` (MAIN + ISOLATED). |
| Main-world hook | `src/injected/hook.iife.ts` (`world: MAIN`, `document_start`) | Hooks `console.*`, `window.onerror`, `unhandledrejection`, `fetch`, `XMLHttpRequest`. Bounded buffer in hidden `#peekaboo-buffer` (the only bridge to the isolated world). Metadata only — no bodies, cookies, or storage values. |
| Content script | `src/content/index.iife.ts` (isolated world, `document_start`) | Records clicks, inputs, navigation as numbered steps; masks password / hidden / card-like inputs. Serves `peekaboo:get-snapshot`, `peekaboo:clear`, `peekaboo:metrics`, `peekaboo:scroll`, `peekaboo:restore-scroll`. Builds `EnvironmentInfo`. |
| Side panel | `src/sidepanel/app.tsx` and friends | The whole UI: capture, annotator, steps, console/network/browser cards, report form, history, settings sheet, exports. |

Supporting libraries:

| File | Role today |
| --- | --- |
| `src/lib/capture.ts` | `chrome.tabs.captureVisibleTab`; full-page = scroll + stitch (hides fixed bars after the first slice; stops after about 12 viewports / 16384 px). |
| `src/sidepanel/recording.ts` | Tab recording via `chrome.tabCapture.getMediaStreamId` + `MediaRecorder` (WebM). 30 s / 60 s. `RecordMode` is `'max'` or `'rolling'` (rotates whole clips; this is **not** the Phase 2 event replay buffer). |
| `src/lib/annotate.ts` + `src/sidepanel/annotator.tsx` | Canvas annotation. Tools already: `pen`, `arrow`, `rect`, `blur` (pixelate), `text`. Shapes use relative 0–1 coordinates. `flattenImage` burns marks into a PNG for export. Undo in `app.tsx` is `shapes.slice(0, -1)` — no redo. |
| `src/lib/db.ts` | IndexedDB name `peekaboo`, **version 1**, stores `reports`, `media`, `drafts` (key `tabId`). 14-day draft pruning. |
| `src/shared/types.ts` | `Severity`, `ConsoleEntry`, `NetworkEntry`, `Step`, `EnvironmentInfo`, `Snapshot`, `PageMetrics`, `Shape`, `ReportInput`, `HookState`. |
| `src/shared/markdown.ts`, `src/shared/format.ts` | Markdown report and helpers (`severityLabel`, `numberedSteps`, `browserName`, `platformName`, `slugify`, and others). |
| `src/lib/pdf.ts` | pdf-lib, lazy-loaded from `app.tsx`. Workspace copy still uses Helvetica and strips non-ASCII; the owner's tree already embeds a Hindi font — edit *that* tree. |
| `src/lib/zip-report.ts` | fflate ZIP: `report.md`, `report.json`, `console.json`, `network.json`, `environment.json`, `attachments/`. |

Data flow stays: page → main-world hook → `#peekaboo-buffer` → content script → side panel (`chrome.tabs.sendMessage`) → IndexedDB → download or (new) tracker API.

Settings today: a small sheet in `app.tsx` (`recordMode`, `recordSeconds`) in `chrome.storage.local`. Manifest already has `storage`, `unlimitedStorage`, and `commands._execute_action` (`Alt+Shift+B` opens the panel). Required host access is `http://*/*` and `https://*/*`.

### 1.3 Folder structure after Phase 2

New files are marked with `(new)`. Keep names stable so this plan stays accurate.

```
peekaboo/
├─ manifest.config.ts
├─ vite.config.ts  tsconfig.json  playwright.config.ts
├─ package.json
├─ .github/workflows/ci.yml          (new)
├─ scripts/                          make-icons.mjs, zip-dist.mjs
├─ demo/                             server.mjs, checkout.html  (add banner / storage fixtures as needed)
├─ site/                             (new) GitHub Pages landing (see section 4.10)
├─ src/
│  ├─ background/index.ts            (commands, permission events, offscreen, outbox flush)
│  ├─ content/index.iife.ts          (banner, env keys, last-30s window, shortcut-friendly snapshot)
│  ├─ injected/hook.iife.ts          (timestamped buffer, optional 30s window)
│  ├─ offscreen/                     (new) offscreen.html + main.ts (recording + image work with panel closed)
│  ├─ lib/
│  │  ├─ annotate.ts, capture.ts, db.ts, pdf.ts, zip-report.ts
│  │  ├─ html-report.ts              (new)
│  │  ├─ settings.ts                 (new) sync/local split, schema version
│  │  ├─ templates.ts                (new)
│  │  ├─ banner.ts                   (new) pattern match helpers (also usable from content)
│  │  ├─ env-extra.ts                (new) zoom / storage key collection helpers
│  │  └─ integrations/               (new)
│  │     types.ts, client.ts, permissions.ts, outbox.ts
│  │     jira.ts, github.ts, trello.ts, azure-devops.ts, linear.ts
│  ├─ shared/                        types, format, markdown, template-render
│  ├─ sidepanel/                     app.tsx, annotator.tsx, recording.ts, icons.tsx, …
│  │  ├─ settings-panel.tsx          (new) extracted from the settings sheet
│  │  ├─ integrations-panel.tsx      (new)
│  │  └─ templates-panel.tsx         (new)
│  └─ assets/
├─ tests/                            extension.spec.ts + new specs per feature
├─ docs/{mockups,screenshots,store}  (new store listing copy and asset checklist)
├─ README.md  PRIVACY.md  CONTRIBUTING.md  LICENSE  PROJECT_PLAN.md
└─ PHASE_2_PLAN.md                   this file (keep it in the repo)
```

---

## 2. Hindi PDF font — recommendation

**Keep Hindi support. Do not ship the 785 KB font in every PDF.**

The owner's V1 always embeds the Devanagari font, so a short English report is about 785 KB instead of about 400 KB. Indian testers need Hindi; English-only teams should not pay for it.

**Do this in the first sprint (carry-over, about 0.5 day):**

1. Move the font bytes to something like `src/assets/fonts/NotoSansDevanagari-Regular.ttf` (or the subset already in use). Do not fetch a font from the network — that would violate "no remote fonts" in `PRIVACY.md`.
2. In `src/lib/pdf.ts`, detect Devanagari (and, if cheap, other characters the standard font cannot draw) before embedding. Use a check such as `const NEEDS_DEVANAGARI = /[\u0900-\u097F]/` and scan `title`, `steps`, `expected`, `actual`, console messages, and custom-field values.
3. If the regex matches, lazy-import the font and embed it with pdf-lib. Otherwise keep `StandardFonts.Helvetica` / `HelveticaBold` (or the current Latin path). English PDFs should land around **400 KB** for the same content they had without Hindi.
4. If a document is mixed (English + Hindi), embed the font once and use it (or a fallback pair) for every text run that needs it. Do not replace Hindi with `?`.
5. Playwright: one English report whose PDF byte length is clearly below the always-embedded size (assert under 550 KB for a small fixture with no screenshots, or compare two builds); one report whose title or steps contain Hindi (`नमस्ते`, a short repro sentence) and whose extracted or rendered text is not `?`.

Status colors (also carry-over): in the Network section of the PDF, paint the status badge **green for 2xx**, **red for failed / 4xx / 5xx**, **grey for canceled / no response**. Do not color the whole line so the text stays readable. Finish this in the same PDF pass.

---

## 3. Phase 2 overview

Phase 2 is **"send it where the team works, and make daily capture faster."** Target **3–4 weeks part-time**, three weekly sprints:

| Milestone | Theme | Features (priority numbers) | Suggested window |
| --- | --- | --- | --- |
| **2.0** | Foundations and daily capture | Hindi font + PDF colors; section 5 shared settings/DB/offscreen; **#7** environment details; **#8** shortcuts; **#4** annotation upgrades | Week 1 |
| **2.1** | Reports the team can shape and share | **#2** templates; **#3** staging/production banner; **#6** HTML export; **#5** last-30s buffer; **#9** settings sync | Week 2 |
| **2.2** | Trackers and launch | **#1** integrations (GitHub + Jira first, then Trello, Azure DevOps, Linear); **#10** store, Pages, CI, privacy, demo script | Weeks 3–4 |

Integrations are the highest *user* priority, but they depend on a settings module, runtime permissions, richer environment data, and a solid report body (templates + HTML). Build those first, then ship trackers.

Bump `package.json` / manifest version to `2.0.0`, `2.1.0`, `2.2.0` at each milestone tag.

---

## 4. Feature specifications

Each feature below has a goal, UX, technical design, acceptance criteria, Playwright cases, effort, and risks. Implement against the real files named in section 1.2.

---

### 4.0 Carry-over: PDF colors and lazy Hindi font

Covered in section 2. **Effort:** 0.5 part-time day. **Risk:** a subsetted font that drops a needed glyph — test real Hindi sentences, not one word.

---

### 4.1 One-click tracker integrations

**Priority 1. Milestone 2.2. Effort: 5–7 part-time days** (GitHub + Jira about 3, Trello about 1, Azure DevOps about 1, Linear about 1, outbox + tests folded in).

#### Goal / user story

As a tester, after I save a Peekaboo report I can click **Send to Jira / GitHub / Trello / Azure DevOps / Linear**, review the fields, and file the bug on my team's tracker with screenshots (and a short video when the API allows). I paste my own token once. Nothing is sent to a Peekaboo server, because there isn't one.

#### UX

- New **Connections** section in the Settings sheet (`src/sidepanel/integrations-panel.tsx`), also reachable from a **Send to…** button on a saved report and on the unsaved form (save-then-send is fine).
- Per tracker: Connect → form (site/org/repo as required, token as `type="password"`, optional username/email) → **Test connection** → success shows the account/site name → **Save**. **Disconnect** deletes the token immediately.
- First connect calls `chrome.permissions.request` for that tracker's hosts. If the user refuses, stop and explain; do not save a token you cannot use.
- Send dialog: tracker picker, destination (project + issue type, repo, board + list, org + project + work-item type, Linear team), title, description (from the active template), severity/priority mapping, attachment checklist (screenshots on by default; video off if the file is large or the API is awkward), **Create**.
- Progress: "Creating issue…", "Uploading screenshot 1/2…", then a success row with the issue key and a link (`Open in Jira`). Copy link button.
- Failures are human: 401 "Token rejected — reconnect", 403 "Missing permission to write issues", 404 "Project not found", network "You're offline — queued to send when you're back."
- Offline / 5xx / 429: offer **Queue and retry**. The outbox is visible under Connections ("2 reports waiting"). Manual Retry / Discard. Do not retry 401/403 automatically.

#### Technical design

**Manifest** (`manifest.config.ts`): add `optional_host_permissions` (not required `host_permissions`):

- Jira Cloud: `https://*.atlassian.net/*`
- GitHub: `https://api.github.com/*`, `https://uploads.github.com/*`
- Trello: `https://api.trello.com/*`
- Azure DevOps: `https://dev.azure.com/*`, `https://*.visualstudio.com/*`
- Linear: `https://api.linear.app/*`

For self-hosted Jira or a custom Azure org URL, call `chrome.permissions.request({ origins: [origin + '/*'] })` with the origin the user typed (`https:` only; reject `http:`).

**Storage**

- `chrome.storage.local` key `peekaboo.connections` (schema versioned): id, provider, baseUrl, displayName, destination fields (project, repo, and so on), token, createdAt, lastTestedAt. Tokens are isolated to this key.
- IndexedDB bump to **version 2** (see section 5): new store `outbox` with id, createdAt, provider, connectionId, payloadMeta (no token), reportId, attempt, nextAttemptAt, lastError.
- Connection *preferences* (last project, field map, default tracker) may later sync (section 4.9). Tokens must not.

**New files**

| File | Responsibility |
| --- | --- |
| `src/lib/integrations/types.ts` | `Provider`, `Connection`, `CreateIssueInput`, `CreatedIssue`, `FieldMap` |
| `src/lib/integrations/client.ts` | Shared `fetch` helper with timeouts, JSON/error parsing, redacted logging (never log Authorization or the token) |
| `src/lib/integrations/permissions.ts` | Host map + `ensurePermission(provider, baseUrl)` |
| `src/lib/integrations/outbox.ts` | Enqueue, list, discard, `flush()` |
| `src/lib/integrations/jira.ts` | Jira Cloud REST v3 |
| `src/lib/integrations/github.ts` | GitHub Issues + attachment strategy |
| `src/lib/integrations/trello.ts` | Trello cards + attachments |
| `src/lib/integrations/azure-devops.ts` | Work item create + attachment |
| `src/lib/integrations/linear.ts` | GraphQL issue create + file upload |
| `src/sidepanel/integrations-panel.tsx` | UI |
| Service worker | `peekaboo:flush-outbox` on `online` and on startup. Add the `alarms` permission only if a periodic flush is truly needed, and document it. |

**Provider notes (use the official APIs, no unofficial scraping):**

- **Jira Cloud.** Auth: Basic `email:apiToken`. Test: `GET /rest/api/3/myself`. Pickers: `GET /rest/api/3/project` and issue types. Create: `POST /rest/api/3/issue` with Atlassian Document Format built from the template (summary, description). Priority map from `Severity`: critical → Highest, high → High, medium → Medium, low → Low — skip a priority the project doesn't have. Attachments: `POST /rest/api/3/issue/{key}/attachments` with `X-Atlassian-Token: no-check` and `multipart/form-data`. Screenshots as PNG; WebM if the size is acceptable, otherwise mention the ZIP/HTML export in the description.
- **GitHub Issues.** Auth: fine-grained personal access token (`Authorization: Bearer`). Test: `GET /user`. Create: `POST /repos/{owner}/{repo}/issues` with a Markdown body from the template. GitHub has no first-class issue-attachment API for these tokens. **Do this:** after creating the issue, upload images and the HTML (or ZIP) as a **secret gist** (`POST /gists`, `public: false`) and comment the gist URL plus inline images for files within gist size limits. If gist create fails (missing `gist` scope), comment a note and still succeed the issue create; tell the user which scope to add. Never commit bug evidence into the destination repo by default.
- **Trello.** Follow current Trello API docs. Auth is typically a user-provided key + token. Do not hard-code a single Peekaboo app key in the repo if that would bind all users to one app; document how the user creates a key, or accept a user-provided key. Test: `GET /1/members/me`. Pickers: boards → lists. `POST /1/cards`, then `POST /1/cards/{id}/attachments`.
- **Azure DevOps.** Auth: personal access token, `Authorization: Basic` with an empty username and the token (or Bearer if the organization requires it). Test: profile or projects list. Create: `POST /{org}/{project}/_apis/wit/workitems/${type}?api-version=7.1` with JSON patch (title, description, severity). Attachments: `POST /_apis/wit/attachments` then PATCH relations (`AttachedFile`).
- **Linear.** Auth: personal API key, GraphQL at `https://api.linear.app/graphql`. Test: `viewer { id name }`. Create with `issueCreate` (teamId, title, Markdown description, priority map). Files: Linear's file upload mutation, then attach to the issue. If upload APIs change, fall back to linking a downloaded ZIP/HTML and document the fallback.

**Field mapping.** Stored per connection: Peekaboo `title`, `steps`, `expected`, `actual`, `severity`, `url`, `environment`, custom template fields → tracker fields. Sensible defaults so a first send works with zero mapping. A "Reset to defaults" action.

**Body.** Reuse the template renderer (section 4.2). Default Markdown (GitHub, Linear, Trello description) or ADF/HTML (Jira, Azure) built from the same placeholders. Include the page URL and a short environment line. Do not include tokens, cookie values, or storage values.

**Service worker.** Integrations may be called from the side panel (it can `fetch` once host permission is granted). The outbox flush should also run in the background so queued items send after the panel is closed. Keep the token in local storage and read it only inside the integration module.

#### Acceptance criteria

- Each of the five providers can connect, test, disconnect, and create an issue against a **mocked** API with at least one screenshot attached (or gist-linked on GitHub).
- A token is never written to IndexedDB reports, exports, logs, or `chrome.storage.sync`.
- Refusing the optional host permission leaves the user unconnected and shows a clear message.
- Offline create enqueues; coming back online sends it once; a 401 does not loop.
- Disconnect removes the token from `chrome.storage.local` (assert by reading storage in a test).
- `README.md` and `PRIVACY.md` describe each optional host, what is sent, and that tokens stay local.

#### Playwright test cases

Use Playwright network mocking (`page.route` / `context.route`) for every tracker host. Never hit live APIs in CI.

1. Settings → Connect GitHub → mock `GET /user` 200 → saved; token field is masked; `chrome.storage.sync` does not contain the token; `chrome.storage.local` does.
2. Send a saved report to GitHub: mock `POST /repos/acme/app/issues` and `POST /gists`; UI shows `#42` and a link; request body has title/steps and no password from the demo checkout field.
3. Jira attach: mock issue create + attachment POST; assert `X-Atlassian-Token` and a multipart file name.
4. Optional permission denied: stub the permissions wrapper so `chrome.permissions.request` resolves false. At minimum, unit-test the wrapper and e2e the "permission required" copy.
5. Outbox: mock create with offline or 503, assert "Queued"; then mock 201 and flush, assert the issue link and an empty queue.
6. Disconnect GitHub: token key gone from local storage.
7. Regression: existing 17 tests still pass, including password masking.

#### Risks

- Chrome Web Store review of optional hosts — mitigate with runtime request, PRIVACY.md, and a single-purpose statement.
- GitHub attachment limits and token scopes — gist fallback must be explicit in the UI.
- Self-hosted Jira URLs can be typed wrong or use `http://` — validate and require `https://`.
- Token leak via error objects or by attaching a connection object to `ReportRow` — never persist the connection on a report.
- Rate limits (429) — honor `Retry-After` in the outbox.

---

### 4.2 Customizable report templates

**Priority 2. Milestone 2.1. Effort: 2 part-time days.**

#### Goal / user story

As a QA lead, I can add custom fields (module, build, environment, test case id) and save Markdown presets so every tester on my team files bugs in our format. I can import and export those presets as JSON and share the file in chat.

#### UX

- **Templates** in Settings. List of presets: built-in **Peekaboo default** (read-only) plus user presets. Create, duplicate, rename, delete, set default.
- Optional **use this template when the URL matches** a glob (same matcher as the banner, section 4.3).
- Field editor: add field — id (slug), label, type (`text`, `select`, `number`, `url`, `date`), required flag, options for select, placeholder, default value. Reorder fields.
- Template body: textarea with placeholders inserted from a helper bar: `{{title}}`, `{{steps}}`, `{{expected}}`, `{{actual}}`, `{{severity}}`, `{{url}}`, `{{when}}`, `{{env}}`, `{{console}}`, `{{network}}`, `{{attachments}}`, `{{envLabel}}`, `{{field.module}}`, and so on. Live preview using the current draft.
- The report form in `app.tsx` renders extra inputs from the **active** template (chosen automatically by URL, or picked from a dropdown). Required fields block Save / Send and say which field is missing.
- **Export JSON** / **Import JSON** (file picker). Import validates schema and does not overwrite the built-in default; name clashes get a " (imported)" suffix or a confirm-replace dialog.
- Markdown, PDF, ZIP `report.md`, HTML export, and tracker bodies all use the rendered template. PDF/HTML still have a structured layout; the template controls the text sections and whether custom fields appear.

#### Technical design

- `src/shared/template.ts` — types + `renderTemplate(template, context)`. Unknown placeholders stay visible as `{{name}}` in preview, and become an empty string in export (one rule, tested).
- `src/lib/templates.ts` — load/save, import/export, select-for-url.
- Storage: `peekaboo.templates` in `chrome.storage.local` first, then migrate to `sync` in section 4.9 (quota-friendly: no screenshots in presets). Schema version field.
- Extend `DraftRow` and `ReportRow` (DB v2) with `templateId` and `customFields: Record<string, string>`. Old reports without these still open.
- `buildMarkdown` in `src/shared/markdown.ts` becomes "default template" output; custom presets go through `renderTemplate`. Keep a compatibility export so existing tests can still import it.
- Sanitize field ids: start with a letter, then letters, digits, or underscore, max 32 characters. Body size cap (for example 20 KB) so sync quota is safe.
- Do not execute any logic in a template. No helpers that run JavaScript. Substitution only. Simple `{{#if field}}…{{/if}}` is a stretch for 2.1 — skip it unless you write a tiny safe parser with tests.

#### Acceptance criteria

- Default template produces a report equivalent to V1 Markdown (same sections).
- A custom preset with a required "Module" select appears on the form; Save is blocked until it is filled; the value appears in Markdown, PDF, HTML, and ZIP.
- Export JSON re-imports on a clean profile and restores fields + body.
- Invalid JSON import shows an error and changes nothing.
- Built-in default cannot be deleted.

#### Playwright test cases

1. Default template Markdown still matches the V1 shape on the demo checkout (title, severity, steps, expected, actual, console, network).
2. Create preset + required select "Module" = Checkout; Save; open the Markdown preview or file and see "Module: Checkout".
3. Save blocked when required field is empty (assert validation text; no new history row).
4. Export JSON, delete preset, import, preset returns.
5. Garbage import shows an error; preset list unchanged.
6. Password masking still holds when a custom field is present.

#### Risks

- `chrome.storage.sync` 8 KB per item and about 100 KB total — keep presets text-only and capped.
- Template injection into HTML export — escape all substituted values in HTML/PDF.
- Breaking `buildMarkdown` callers — keep a compatibility export.

---

### 4.3 Staging / production banner

**Priority 3. Milestone 2.1. Effort: 1 part-time day.**

#### Goal / user story

As a tester, I define URL patterns for Production (red) and Staging (amber) so a clear ribbon appears on matching pages. I never file a bug against the wrong environment, and the report records that label.

#### UX

- Settings → **Environment banners**. A list of rules: name (for example "Production"), color (preset red / amber / green / blue, plus a color input), pattern, enabled toggle. Add / edit / delete. **Test pattern** against the current tab URL and show match / no match.
- Ribbon: a thin, full-width bar at the top of the page, high z-index, readable text (`PROD — api.example.com`), `pointer-events: none` except a tiny optional "hide until next visit" control (not required). Do not block clicks on the site.
- During screenshot / full-page capture, **leave the banner visible** — it is evidence. Document this. Do not hide it in `peekaboo:scroll` the way fixed page chrome is hidden after the first slice.
- The label is added to `EnvironmentInfo` (new optional `environmentLabel?: { name: string; color: string }`) and shown on the Browser card, in Markdown/PDF/HTML, and in tracker bodies (`{{envLabel}}`).

#### Technical design

- `src/lib/banner.ts` (pure functions, imported by the content script and the settings UI): `matchPattern(pattern, url)`. Support host or host+path globs: `*.shop.com`, `staging.shop.com/*`, `https://prod.shop.com/admin*`.
- Prefer globs only, to avoid regular-expression denial of service. If a `/^…$/` regex form is included, cap length, reject nested quantifiers, and write rejection tests for pathological patterns.
- First matching **enabled** rule wins. Order is user-defined (reorder in settings).
- Content script reads `peekaboo.banners` from `chrome.storage.local` (and `storage.onChanged`). Inject or remove a single host element `#peekaboo-env-banner` (shadow DOM preferred, so page CSS cannot restyle it badly). Do not use `#peekaboo-buffer` for this.
- If the page is not http(s), do nothing. If Peekaboo's own UI pages, do nothing.
- Patterns stored as a small array (sync-able in section 4.9).

#### Acceptance criteria

- A rule `127.0.0.1:8731/*` named Staging / amber shows a ribbon on the demo checkout and "Staging" in the side panel and Markdown.
- A non-matching URL shows no ribbon and no label.
- Disabled rules do not match.
- The banner is visible on a screenshot of the demo page.
- Removing all rules removes any existing ribbon without a refresh (`storage.onChanged`).

#### Playwright test cases

1. Save a Staging rule for the demo origin; reload or wait; the demo page's `#peekaboo-env-banner` (or the shadow host) is visible and contains "Staging".
2. Panel Browser card / Markdown contains "Staging".
3. Change the rule host to `example.com`; banner disappears on the demo tab.
4. **Test pattern** in settings reports a match on the current demo URL.

#### Risks

- Sites with `overflow: hidden` on `html`/`body` or fixed headers may overlap — use a reasonably high z-index (for example 2147483646, below a possible full-screen video) and `position: fixed`.
- Isolated world is the right place for the ribbon. Do not put it in the MAIN world.
- A pattern typo can label production as staging or the reverse — show the Test control and a live "this tab: Production" hint in settings.

---

### 4.4 Annotation upgrades

**Priority 4. Milestone 2.0. Effort: 2 part-time days.**

#### Goal / user story

As a tester, I can blur or solid-redact private data, drop numbered markers, crop to the interesting region, and add text boxes, and I can undo and redo my marks before I save.

#### UX

- Toolbar in `app.tsx` grows beyond the current five tools (`pen`, `arrow`, `rect`, `blur`, `text` in `TOOLS`). Add **Redact** (solid fill), **Marker** (auto-numbered), **Crop**, keep **Text**, and add a **Text box** (wrapped text inside a rectangle). Undo **and Redo**. Shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y.
- Blur stays the existing pixelate path in `drawBlur` (`src/lib/annotate.ts`) — good for faces. Redact is an opaque rounded rectangle (default nearly black) for emails, tokens, and account numbers. Both are clearly labeled: "Blur" vs "Redact".
- Numbered markers: click to place; numbers are 1, 2, 3… in place order among marker shapes only. Deleting or undoing a marker renumbers. High-contrast disc + white numeral.
- Crop: drag a rectangle, confirm (checkmark / Enter) or cancel (Escape). Non-destructive until confirmed; then the image is cropped and existing shapes are remapped into the new relative coordinate space. A second crop is allowed. Offer "Reset crop" that restores the original blob from `media` if you keep the uncropped bytes (recommended: store `originalMediaId` on the attachment, or keep the original blob until the report is saved).
- Text box: drag a box, type; text wraps inside. Distinct from the existing single-line `text` tool. Recommended: keep click-to-type text, and add an explicit Text box tool.
- Undo/redo stacks are per attachment, not global. Switching thumbnails keeps each stack.

#### Technical design

Extend `Shape` in `src/shared/types.ts` with:

- `{ type: 'redact'; color: string; x, y, w, h: number }`
- `{ type: 'marker'; n: number; color: string; x, y: number }`
- `{ type: 'textbox'; color: string; size: number; x, y, w, h: number; text: string }`

Crop is **not** a shape. After confirm, replace the attachment's image blob (`putMedia`) and map shapes: `nx = (x - crop.x) / crop.w`, and drop shapes fully outside the crop.

- `src/lib/annotate.ts`: `drawRedact`, `drawMarker`, `drawTextbox`, `remapShapesForCrop`, `renumberMarkers`.
- `src/sidepanel/annotator.tsx`: new tools, crop draft + confirm. Lift history into `app.tsx` or a `useAnnotationHistory` helper so Undo/Redo buttons and shortcuts share one stack (`past[]`, `future[]`). Today's `shapes.slice(0, -1)` has no redo — replace it.
- Cap history (for example 50) so memory stays bounded.
- `flattenImage` must paint new shape types (exports, PDF, ZIP, and trackers all depend on this). Use a TypeScript exhaustiveness check (`never`) so a new shape cannot be forgotten.

#### Acceptance criteria

- Blur, redact, marker, crop, text, and text box all survive flatten and appear in a PNG used by PDF/ZIP.
- Markers renumber after undo.
- Undo then redo restores the exact previous shapes.
- Crop remaps arrows/markers correctly (a marker in the cropped region is still on the same visual feature).
- Passwords in the *page* are still not in the report; redact is only visual.

#### Playwright test cases

Annotation e2e on a canvas is brittle. Prefer a unit-style file `tests/annotate.spec.ts` plus a light e2e:

1. Unit: `paintShapes` / `flattenImage` for redact, marker, textbox; a pixel in a redact region is near black; marker draws a digit.
2. Unit: `remapShapesForCrop` math.
3. Unit: undo/redo stack helper.
4. E2E: toolbar buttons are present (`getByRole('toolbar', { name: 'Annotation tools' })` contains Redact, Marker, Crop, Text box, Redo). If canvas clicks are reliable in headed CI, also click Marker, click the canvas, click Undo, and assert state; otherwise keep that path as a unit test.

#### Risks

- Crop + relative coordinates is the easy place to introduce off-by-one bugs — unit-test it.
- `flattenImage` forgetting a new shape type would silently drop marks in exports — exhaustiveness check is required.
- Large full-page images + history of blobs — keep undo for shapes in memory; for crop, keep at most one original + current blob.

---

### 4.5 Rolling "last 30 seconds" replay buffer

**Priority 5. Milestone 2.1. Effort: 1.5–2 part-time days.**

#### Goal / user story

As a tester, I can opt in so Peekaboo keeps the last 30 seconds of clicks, console, and network events. When a bug appears, I press **Use last 30 seconds** and the steps and logs fill in, even if I was not already recording a video.

This is **not** the existing `RecordMode: 'rolling'` in `src/sidepanel/recording.ts` (that rotates WebM clips). Do not confuse the two. Video frame-accurate trim stays Phase 3.

#### UX

- Settings: **Keep the last 30 seconds of activity** (off by default). Duration: 15 / 30 / 60 seconds. Short explainer: "Stays in memory on each tab. No video. No page content values. Turn off anytime."
- On the panel: when the buffer is on, a compact hint "Buffer live — 12 steps, 3 errors in the last 30s". Button **Use last 30 seconds** fills (or offers to replace) the steps textarea and filters the console/network cards to that window. It does not delete older events from the underlying hook until the user clears.
- If the buffer is off, no extra memory is kept beyond today's bounded hook lists, and the button is hidden.
- Clear / New report also clears the windowed view.

#### Technical design

- Hook (`src/injected/hook.iife.ts`) already stores timestamped `at` fields. Keep that. Cap: for example 200 console entries, 200 network entries, drop oldest. When the setting is on, you may raise the cap slightly but still drop by age and count.
- Content script (`src/content/index.iife.ts`): same caps for `steps` (for example 100). Add message `peekaboo:get-window` with `{ ms: number }` returning steps/console/network with `at >= now - ms`.
- Setting read via `chrome.storage` in the content script; default off. The opt-in is about user expectation and about not expanding caps until the user turns it on. Filtering a list you already have by timestamp is fine once opted in.
- Memory caps (must document in PRIVACY.md): console 200 entries when opted in (existing cap when off), 4,000 characters per message (already V1); network 200, URLs already redacted; steps 100, existing tidy length. Hard ceiling on estimated serialized `#peekaboo-buffer` size (for example 512 KB). If exceeded, drop oldest.
- No persistence to IndexedDB for the live buffer (a full navigation may reset it; SPA navigations should keep it — today's hook already survives in-page nav). Do not use `sessionStorage` for console bodies (risk of leaking into the page). In-memory only.
- `app.tsx`: button handler requests the windowed snapshot and applies it. Recommended behavior: the button filters the view; a "Show all" link restores the full lists.

#### Acceptance criteria

- With the setting off, behavior matches V1 (no new button).
- With the setting on, performing actions on the demo page, waiting, then clicking **Use last 30 seconds** fills steps/console/network only with events from that window (a console error older than the window is excluded).
- Password values never appear in the windowed steps.
- Caps are enforced (unit test with injected overflow).

#### Playwright test cases

1. Setting off: button named like "last 30" is not visible.
2. Setting on: demo checkout generates a console error; click the button; steps or console list include the payment error.
3. Arrange an old log older than the window; it does not appear after **Use last 30 seconds**; "Show all" restores it.
4. Password field still masked in windowed steps.

#### Risks

- Memory on long-lived tabs — caps are mandatory.
- Clock skew: use `Date.now()` consistently in hook and content (already `at: number`).
- Users may expect a video replay like Jam — the UI must say "steps and logs, not video."

---

### 4.6 Single self-contained HTML report export

**Priority 6. Milestone 2.1. Effort: 1–1.5 part-time days.**

#### Goal / user story

As a tester, I can download one `.html` file that a developer opens in any browser — screenshots, steps, console, network, and environment — without installing Peekaboo.

#### UX

- New **Export HTML** button next to Copy Markdown, PDF, and ZIP in `app.tsx`.
- The file is `peekaboo-<slug>-<date>.html`. It opens offline (double-click). Looks like Peekaboo (gradient header, system-ui or a tiny inlined subset of Nunito — **do not** request fonts from the network).
- Images inlined as `data:image/png;base64`. Video: inline only if the WebM is under a cap (for example 8 MB); otherwise a clear note "Screen recording was too large to inline — use the ZIP export."
- Network status colors match the PDF (200 green, failed red, canceled grey).
- Footer: "Captured locally with Peekaboo. This file was not uploaded."

#### Technical design

- New lazy module `src/lib/html-report.ts`, same loading style as `pdf.ts` / `zip-report.ts` from `app.tsx`.
- Build a complete HTML string; escape every dynamic value. Inline CSS in a style tag. No external scripts. No `fetch`. Prefer no JavaScript at all; if you add a tiny lightbox, it must be inline and self-contained.
- Reuse template rendering (section 4.2) for text sections and custom fields.
- Attachments read from IndexedDB via existing `getMedia` + `flattenImage` for annotated screenshots.

#### Acceptance criteria

- The HTML file has no `http(s):` resource references (except `data:` URLs, and page URLs shown as text). A test greps the output for `src="http` and `@import`.
- Screenshots are visible when the file is opened as a document in Playwright.
- Hindi text in steps is present (UTF-8 meta tag).
- Passwords do not appear.
- A large video is omitted with the note, not silently dropped without explanation.

#### Playwright test cases

1. Export HTML on the demo report with one screenshot; parse the download; contains title, steps, console error text, a `data:image/png` URL, and the footer.
2. No external network URLs in `src` or asset `href`.
3. Open the HTML in a new page and assert the heading and an `img` that has non-zero width.
4. Password masking.
5. Custom field from section 4.2 appears when a preset is active.

#### Risks

- Huge base64 full-page images — acceptable for a local file; if the document exceeds a few tens of MB, warn in a toast.
- Cross-site scripting if values are not escaped — treat this as a security bug.

---

### 4.7 Environment details

**Priority 7. Milestone 2.0. Effort: 0.5–1 part-time day.**

#### Goal / user story

As a developer reading a report, I see the browser, OS, viewport, zoom, and locale. I also see the *names* of `localStorage`, `sessionStorage`, and cookie keys on the page, never their values, so I can tell if a feature flag key was present.

#### UX

- Browser card in `app.tsx` shows the new fields in a readable block (not a raw user-agent dump as the only line).
- Markdown / PDF / HTML / ZIP `environment.json` include them.
- If storage access throws, show "Storage keys unavailable" instead of failing the snapshot.

#### Technical design

Extend `EnvironmentInfo` in `src/shared/types.ts` (all new fields optional so old reports still type-check):

- `zoom?: number` — `visualViewport.scale`, else 1
- `locale?: string` — `navigator.languages` joined, in addition to existing `language`
- `cookieKeys?: string[]` — names only, from `document.cookie`
- `localStorageKeys?: string[]`
- `sessionStorageKeys?: string[]`
- `colorScheme?: 'light' | 'dark' | 'unknown'`

Collect in `environment()` inside `src/content/index.iife.ts` (helpers may live in `src/lib/env-extra.ts` if they stay pure enough, or stay in the content script if they need DOM APIs).

**Rules:**

- Cookie names from `document.cookie` only (non-HttpOnly). **Do not** add the `cookies` permission and **do not** call `chrome.cookies`.
- Storage: `Object.keys(localStorage)` / `sessionStorage` inside a try/catch. Never read values with `getItem`.
- Cap lists (for example 100 keys, 80 characters per name) and sort them.
- Zoom: `window.visualViewport?.scale ?? 1`, and still keep `devicePixelRatio`.
- Update `src/shared/markdown.ts`, `src/lib/pdf.ts`, `src/lib/zip-report.ts`, HTML export, and the Browser card UI.
- PRIVACY.md: explicitly "key names only, never values."

#### Acceptance criteria

- Demo page (add a couple of `localStorage` keys and a cookie in `demo/checkout.html` if they are not there) shows those **names** in the panel and in `environment.json`.
- Planted values such as `localStorage.setItem('demoToken', 'secret-value')` never appear in Markdown, HTML, PDF, ZIP, or the DOM of the panel.
- Zoom is present (1 on a default test profile).

#### Playwright test cases

1. Fixture sets `localStorage['demoFlag'] = 'super-secret'` and cookie `session=super-secret`; export Markdown + ZIP `environment.json`; assert `demoFlag` and `session` names appear; assert the secret value does not appear anywhere in those files or the panel text.
2. Browser card shows Chrome / the OS / viewport / zoom / locale.
3. Existing environment lines (URL, viewport) still present.

#### Risks

- Some sites throw `SecurityError` on storage — must catch.
- Testers may think missing HttpOnly cookie names means the session cookie is absent — one-line note: "HttpOnly cookies are not listed."

---

### 4.8 Keyboard shortcuts and quick capture

**Priority 8. Milestone 2.0. Effort: 1.5–2 part-time days** (includes an offscreen document so capture works if the panel is closed).

#### Goal / user story

As a tester, I press a shortcut to screenshot, start/stop recording, or capture the full page without opening the side panel. When I later open Peekaboo, the capture is already on the draft for that tab.

#### UX

Defaults (user-changeable at `chrome://extensions/shortcuts`):

| Command | Suggested key | Action |
| --- | --- | --- |
| `_execute_action` | `Alt+Shift+B` | Open the panel (already in `manifest.config.ts`) |
| `peekaboo-screenshot` | `Alt+Shift+S` | Visible-tab screenshot onto the current tab's draft |
| `peekaboo-fullpage` | `Alt+Shift+F` | Full-page capture onto that draft |
| `peekaboo-record` | `Alt+Shift+R` | Toggle tab recording (start / stop and attach WebM) |

- On capture, prefer **no new permission**: flash the action badge text via `chrome.action.setBadgeText` and clear it after two seconds ("Peekaboo: screenshot saved" is more than a badge can hold — use a short mark such as `OK` or `1`). If you instead add `notifications`, document it in PRIVACY.md.
- If permission is missing for the tab, the badge shows `!` and the next panel open explains "Click the Peekaboo icon on this tab, or grant permission, then try again."
- Settings lists the shortcuts and links to `chrome://extensions/shortcuts`. That URL may be privileged — if a click cannot open it, show the path as copyable text.

#### Technical design

- `manifest.config.ts` `commands` entries as above. Keep `minimum_chrome_version` 116 (offscreen documents are available well below that floor).
- `src/background/index.ts`: `chrome.commands.onCommand`. Resolve the active http(s) tab. Do not run on `chrome://` pages — badge an explanation.
- **Offscreen document** `src/offscreen/index.html` + `src/offscreen/main.ts`, declared under the `offscreen` permission. Use it for:
  - `MediaRecorder` when the side panel is not open (move the logic from `src/sidepanel/recording.ts` into a shared module, for example `src/lib/recording.ts`, imported by both).
  - Canvas stitch if the service worker cannot use DOM APIs.
- `capture.ts` today runs in the panel (timers and `document.createElement('canvas')`). For a panel-closed screenshot, `chrome.tabs.captureVisibleTab` can run in the service worker (returns a data URL). Full-page stitch still needs a DOM canvas, so send slices to the offscreen document. Writing the blob with `putMedia` / `saveDraft` in `src/lib/db.ts` can happen in the service worker or offscreen — pick one and keep it consistent.
- When `app.tsx` opens or gains focus, reload the draft (listen for a `peekaboo:draft-updated` runtime message).
- Recording toggle: if a recording is live, the command stops it. If the panel is open, keep the existing in-panel timer in sync via messages (`peekaboo:recording-state`).

#### Acceptance criteria

- With the panel closed, the screenshot command adds a PNG to the tab draft; opening the panel shows the thumbnail.
- Record command starts and stops a WebM without the panel open; the page does not freeze (V1 already fixed this — do not regress).
- Commands are listed in the manifest and described in README / PRIVACY if any permission is added (`offscreen`, optionally `notifications`).
- Shortcuts do nothing harmful on `chrome://` or the Web Store.

#### Playwright test cases

Playwright cannot reliably press global Chrome commands. Test through the service worker:

1. From the service worker (or a shared handler the test can call), run the `peekaboo-screenshot` path for the demo tab; open the panel; a thumbnail appears (`data-testid="thumbnails"`).
2. Same for full-page (may be slower; assert a `fullpage` attachment kind).
3. Record start then stop via the handler; a video thumbnail or preview is present. Use fake media-stream flags as needed.
4. Command against a `chrome://` tab (or no http tab) does not throw and does not write a draft.

Also unit-test command name routing.

#### Risks

- `tabCapture` / `captureVisibleTab` without a user gesture — a *command* counts as a user gesture in Chrome; still handle failure.
- Offscreen document lifetime: close it when recording ends; only one offscreen document at a time.
- Migrating `recording.ts` can regress "any tab, no freeze" — keep the 17 tests and add the panel-closed path rather than rewriting in place without a shared module.

---

### 4.9 Settings sync via `chrome.storage.sync`

**Priority 9. Milestone 2.1. Effort: 1 part-time day.**

#### Goal / user story

As a tester who uses Chrome on two computers, my templates, banner rules, shortcut preferences, and UI settings appear on both. My bug reports, screenshots, recordings, and API tokens stay only on the machine that captured them.

#### UX

- Settings footer: **Sync settings across my Chrome profiles** (on by default if the user is signed into Chrome, but must degrade if sync is unavailable). One line: "Reports and tracker tokens are never synced."
- A **Sync now** button is unnecessary if `storage.sync` is automatic; show "Settings sync with your Chrome account" and the last error if a quota limit is hit.

#### Technical design

- New `src/lib/settings.ts` — the only module that reads/writes settings. Schema version `peekaboo.settingsVersion`.
- **sync** (small JSON): templates, banner rules, recordMode / recordSeconds, buffer on/off + duration, default tracker id and field maps **without tokens**, last-used template id, UI prefs (for example default export format).
- **local only:** connections + tokens, outbox, leftovers during migration, any oversized object that failed to sync.
- **IndexedDB only:** reports, media, drafts. No change.
- On startup: if local has settings and sync is empty, write local → sync once (migration). If both exist, **sync wins** for the syncable keys (document this; last-write-wins is Chrome's model). Merge is not required in 2.1.
- Listen to `chrome.storage.onChanged` in the panel and content script so the other device or other tab updates live.
- Quota: serialize templates + banners and reject or trim with a visible error before writing if the payload is too large (stay under 80 KB as a safety margin). 8 KB per item — split templates into `peekaboo.template.<id>` if needed, stay under Chrome's item count limit.
- **Never** write a key whose value's JSON includes `token`, `pat`, `apiKey`, or `password`. Add a unit test that a mistaken attempt to sync a connections object is blocked by the settings module.

#### Acceptance criteria

- Changing a banner rule or template is visible in `chrome.storage.sync`.
- A saved report and a saved Jira token exist only in IndexedDB / `chrome.storage.local`.
- Quota overflow shows an error and keeps the previous sync payload intact.

#### Playwright test cases

1. Save a template; `chrome.storage.sync.get` (via the service worker) contains the template body and not a token.
2. Save a fake GitHub token; `chrome.storage.sync.get` does not contain that string; `local` does.
3. `listReports()` still works when sync is stubbed to fail (IndexedDB path).
4. Guard unit test: settings module refuses to sync a connection object.

#### Risks

- Users assume reports will sync — the copy must be blunt.
- Enterprise Chrome may disable sync — fall back to local silently.
- Split keys and race conditions — write through one module with a queue.

---

### 4.10 Launch: store, privacy, demo video, GitHub Pages, CI

**Priority 10. Milestone 2.2. Effort: 2–3 part-time days** (spread across the last week; CI can land earlier).

#### Goal / user story

As Rajesh / RK TechLab, I can ship Peekaboo 2.x to the Chrome Web Store and GitHub with a clean listing, an honest privacy page, a CI pipeline, a landing site, and a script I can film for the RK TechLab YouTube channel.

This plan writes the copy, asset specs, site structure, workflow file, and a shot list. It does **not** require Kiro to upload to the Store, pay the $5 fee, or publish the YouTube video.

#### 4.10.1 Chrome Web Store assets and listing

Put sources and export-size PNGs in `docs/store/` and list them in `docs/store/LISTING.md`.

| Asset | Size | Notes |
| --- | --- | --- |
| Screenshots | 1280×800 or 640×400 | At least 5: side panel on a bug, annotation (blur/redact/markers), environment banner, HTML/PDF export, Send to GitHub/Jira |
| Small promo tile | 440×280 | Logo + "Peekaboo" + "Local-first bug capture" |
| Marquee (optional) | 1400×560 | Only if easy |
| Icon | 128 already exists from `scripts/make-icons.mjs` | |

**Listing copy (draft in LISTING.md, English):**

- **Short description** (132 characters or fewer): "Capture a bug on any page — screenshot, recording, console, network — and keep the report on your device."
- **Category:** Developer Tools.
- **Single purpose:** "Peekaboo captures screenshots, short recordings, and page diagnostics so testers can file a bug report. Data stays on the device unless the user sends a report to their own tracker."
- **Long description:** what it does, local-first, no account, exports (Markdown, PDF, HTML, ZIP), optional one-click send to Jira / GitHub / Trello / Azure DevOps / Linear with the user's token, staging banner, templates. End with a permissions summary and a link to the privacy page.
- **Permission justifications** (also in PRIVACY.md): existing hosts for capture; `sidePanel`, `activeTab`, `scripting`, `tabCapture`, `storage`, `unlimitedStorage`; new `offscreen` if added; `optional_host_permissions` for each tracker; `commands`. No remote code. No analytics.

#### 4.10.2 Privacy disclosures

Update `PRIVACY.md` in the same milestone as the features, then do a final pass in 2.2:

- Tokens in `chrome.storage.local` only; what each tracker receives (title, description, attachments the user selected).
- Settings sync: what syncs and what does not.
- Banner injection on matching pages.
- Environment: storage and cookie **key names only**.
- Last-30s buffer: in-memory, opt-in, caps.
- HTML export is a local download.
- "No Peekaboo backend" still true.
- How to disconnect a tracker and how uninstall deletes data.

Host the same file on GitHub Pages so the Store has a stable privacy URL (`https://<user>.github.io/peekaboo/privacy/`).

#### 4.10.3 Demo video script (RK TechLab YouTube)

Write `docs/store/DEMO_VIDEO.md` — a 90–120 second shot list, not the video itself:

1. Title card: Peekaboo — local-first bug capture (5 s).
2. A tester hits a failure on a demo site; the staging banner is visible (5 s).
3. Alt+Shift+S screenshot; panel opens; blur a token; numbered markers; crop (20 s).
4. Steps already filled; console + network (200 green, 500 red) (15 s).
5. Export HTML and open it in a clean browser (10 s).
6. Send to GitHub; issue appears with images (15 s).
7. "No account. Nothing uploaded until you say so." Install CTA + GitHub star (15 s).

Mention Hindi PDF only if you have a short on-screen example. The owner films and uploads; Kiro does not need YouTube access.

#### 4.10.4 GitHub Pages landing

- Static site in `site/` (plain HTML/CSS or a tiny build — no extra framework unless already needed). Brand colors, mascot, 3 screenshots, feature grid (capture, annotate, local exports, optional trackers), "Why local-first", install links (Web Store when live, plus "Load unpacked" / release zip), privacy link, MIT license, RK TechLab credit.
- GitHub Actions deploys `site/` to Pages on main.
- No analytics cookies. No third-party scripts.

#### 4.10.5 GitHub Actions CI

New `.github/workflows/ci.yml`:

1. `ubuntu-latest`, Node 20, `npm ci`.
2. `npx tsc --noEmit`.
3. `npm run build` (icons + Vite + `scripts/zip-dist.mjs`).
4. `npx playwright install chromium --with-deps`.
5. `xvfb-run -a npx playwright test`.
6. Upload `release/peekaboo-*.zip` and Playwright traces on failure as artifacts.
7. On tag `v*` (for example `v2.2.0`), attach the zip to a GitHub Release.

`playwright.config.ts` already expects headed Chromium and the demo server — keep `xvfb-run`. Document this in CONTRIBUTING.md.

#### Acceptance criteria

- CI is green on a pull request in a repo that has Actions enabled.
- `docs/store/LISTING.md` and `DEMO_VIDEO.md` exist and match the shipped features.
- `site/index.html` + `site/privacy.html` (or equivalent) render; privacy text matches `PRIVACY.md`.
- Store screenshot files exist at the required sizes (Kiro can capture from the demo + extension under xvfb, then crop or pad to 1280×800).

#### Playwright / CI test cases

- Workflow file is valid YAML and runs the commands above (manual once on GitHub; locally `xvfb-run -a npx playwright test` still passes).
- Optional: a smoke test that `site/index.html` contains "Peekaboo" and a link to privacy.

#### Risks

- Broad host permissions still get extra Store review — the local-first story and optional tracker hosts help.
- Screenshot text must be real UI, not the old AI mockup typo ("Attactition").
- Do not commit secrets into Actions (no tokens).

---

## 5. Shared foundations (do these first)

Implement this thin layer at the start of milestone 2.0 so later features do not each invent storage and messaging.

1. **`src/lib/settings.ts`** — typed get/set, schema version, local vs sync partition, write queue, `onChanged` helper.
2. **IndexedDB `DB_VERSION = 2`** in `src/lib/db.ts` — add `outbox`; extend `DraftRow` / `ReportRow` with optional `templateId` and `customFields`; keep v1 data readable in `onupgradeneeded`.
3. **Offscreen document** — manifest `offscreen` permission, `src/offscreen/*`, message API for stitch, record-start, record-stop, and write-media if needed. Move shared recording helpers out of `src/sidepanel/recording.ts`.
4. **Runtime messages** — keep the `peekaboo:` prefix. New types should be listed in a small `src/shared/messages.ts` union so background, content, panel, and offscreen stay aligned.
5. **Permissions helper** — `src/lib/integrations/permissions.ts` can live early even before tracker UIs, with unit tests.
6. **Extract settings UI** from the growing sheet in `app.tsx` so Connections, Templates, Banners, and Shortcuts do not turn `app.tsx` (already about 1,300 lines) into an unmaintainable file. `app.tsx` should orchestrate; panels should be components.

---

## 6. Milestone breakdown and effort

Part-time days assume a few focused hours, not a full corporate day. Total **about 16–21 part-time days, which is 3–4 weeks**.

| Sprint | Days | Work |
| --- | --- | --- |
| **2.0 — Week 1** | 5–6 | Section 5 foundations (1) · section 2 Hindi font + PDF colors (0.5) · #7 environment (0.5–1) · #8 shortcuts + offscreen (1.5–2) · #4 annotations (2) · regression of the existing 17 tests |
| **2.1 — Week 2** | 5–6 | #2 templates (2) · #3 banner (1) · #6 HTML export (1–1.5) · #5 last-30s buffer (1.5–2) · #9 settings sync (1) |
| **2.2 — Weeks 3–4** | 6–8 | #1 GitHub + Jira (3) · Trello (1) · Azure DevOps (1) · Linear (1) · outbox polish · #10 CI early in the week, store assets, Pages, LISTING + DEMO_VIDEO, PRIVACY/README pass (2–3) · buffer day for review |

If time runs short, **ship 2.2 with GitHub + Jira only**, and leave Trello / Azure DevOps / Linear as a fast 2.2.1. Do not ship integrations without the outbox, the permission prompt, and the token-isolation tests.

Suggested git tags: `v2.0.0`, `v2.1.0`, `v2.2.0`.

---

## 7. Task checklist (Kiro — execute in this order)

Tick these in order. After each group, `npm run build` and the Playwright suite must be green.

### 7.1 Baseline and carry-over

- [ ] Confirm you are in the owner's current repo (17 tests, Hindi PDF, old-tab inject, Delete all). Run `npm install && npm run build && xvfb-run -a npx playwright test`.
- [ ] Read `PRIVACY.md`, `manifest.config.ts`, `src/shared/types.ts`, `src/lib/db.ts`, `src/sidepanel/app.tsx`, `src/background/index.ts`.
- [ ] Lazy-load the Devanagari font in `src/lib/pdf.ts` only when Devanagari characters are present; add English-size and Hindi-glyph tests.
- [ ] Finish PDF network status colors (2xx green, failed red, canceled grey).

### 7.2 Foundations

- [ ] Add `src/lib/settings.ts` and route the existing record-mode settings through it (no behavior change).
- [ ] Bump IndexedDB to v2 with a safe upgrade path; extend types for optional `templateId` / `customFields`.
- [ ] Add `src/shared/messages.ts`.
- [ ] Add the offscreen document and move shared recording/stitch APIs; panel recording still works.
- [ ] Extract `src/sidepanel/settings-panel.tsx` from `app.tsx` without UX regressions.

### 7.3 Milestone 2.0 features

- [ ] #7 Extend `environment()` in `src/content/index.iife.ts`; demo fixture keys; exports + tests (names only).
- [ ] #8 Manifest commands; background handlers; quick capture with the panel closed; badge feedback; README note.
- [ ] #4 New shape types, tools, undo/redo, crop remap, flatten exhaustiveness; unit tests + toolbar e2e.
- [ ] Tag / version `2.0.0` when the above is green.

### 7.4 Milestone 2.1 features

- [ ] #2 Template model, default compatible with V1 Markdown, form fields, import/export JSON, tests.
- [ ] #3 Banner matcher, settings UI, content-script ribbon (shadow host), `environmentLabel` on reports, tests.
- [ ] #6 `src/lib/html-report.ts`, Export HTML button, escape + no external assets, tests.
- [ ] #5 Opt-in last-30s buffer, caps, `peekaboo:get-window`, panel button, tests.
- [ ] #9 Split sync vs local; migrate record settings; token guard tests.
- [ ] Version `2.1.0`.

### 7.5 Milestone 2.2 features

- [ ] `optional_host_permissions` + `permissions.ts`.
- [ ] Integrations client, outbox store, settings Connections UI (test connection, disconnect).
- [ ] GitHub Issues + gist/image comment path, mocked e2e.
- [ ] Jira Cloud issue + attachments, mocked e2e.
- [ ] Trello, Azure DevOps, Linear, each with a mocked happy path and a 401 path.
- [ ] Outbox retry / discard / no 401 loop.
- [ ] `.github/workflows/ci.yml` (typecheck, build, `xvfb-run` Playwright, zip artifact, tag release).
- [ ] `docs/store/LISTING.md`, screenshots at 1280×800, promo 440×280, `DEMO_VIDEO.md`.
- [ ] `site/` landing + privacy page; Actions deploy if the repo uses Pages.
- [ ] Final `README.md` + `PRIVACY.md` pass for every new permission and sync/token behavior.
- [ ] Version `2.2.0` and write the release notes.

### 7.6 Do not do in this phase

- [ ] Do not build Playwright / Selenium / Cypress script export.
- [ ] Do not add AI (OpenAI, Gemini, Ollama).
- [ ] Do not add a Peekaboo backend, account, or Google Drive uploader.
- [ ] Do not sync reports or tokens.
- [ ] Do not add the `cookies` permission.

---

## 8. Definition of done (Phase 2 complete)

Phase 2 is done when **all** of the following are true:

1. Every feature in sections 4.1–4.10 is implemented as specified, or a leftover is explicitly deferred in the release notes (only allowed deferral: Trello / Azure DevOps / Linear as 2.2.1).
2. `npm run build` produces a zip; version is `2.2.0` (or `2.2.1` if those three trackers also shipped).
3. `xvfb-run -a npx playwright test` is green, including the original V1 cases (panel, console/network, password masking, Markdown) and the new cases listed per feature. Count should land well above the current 17 — do not delete old tests to make a green run.
4. Tokens cannot be found in `chrome.storage.sync`, report exports, or test artifacts.
5. English PDFs stay roughly at the pre-font size; Hindi PDFs still render Devanagari.
6. `PRIVACY.md` and `README.md` match the shipped permissions and data flows.
7. CI workflow exists and is documented; store listing copy and demo shot list exist; Pages site builds locally.
8. No Phase 3 scope sneaked in.

---

## 9. Out of scope → Phase 3

Do not implement these in Phase 2, even as "quick extras." They are the next differentiator after launch.

- **Test-script export.** Turn recorded steps into Playwright, Selenium, or Cypress scripts in TypeScript, Java, or Python. Needs a richer step model (selectors: `data-testid` > id > role+name > CSS; actions; waits) and golden-file tests per generator.
- **Optional AI.** Off by default. Draft title / summary / steps / severity with the user's own OpenAI or Gemini key, or a local Ollama model at `http://localhost:11434`. Show exactly what will be sent; redact first; never send screenshots unless the user opts in. No Peekaboo-hosted model.
- **True video trim** of a rolling last-N-seconds WebM, microphone notes, and session-replay-lite (DOM event timeline).
- **Google Drive** "save and share a link," hosted sync, accounts, a Pro tier, or any Peekaboo backend.
- **Dark mode** (nice later, not required to close Phase 2).
- **Selector-grade recorder upgrades** except where a Phase 2 feature already needs a small hook change.

When Phase 2 is tagged, write a short `PHASE_3_PLAN.md` only if the owner asks.

---

## 10. Quality bar and test notes

- Prefer adding files under `tests/` (`extension.spec.ts` for flows, `annotate.spec.ts` / `templates.spec.ts` / `settings.spec.ts` for pure modules). Reuse the existing harness: persistent Chromium context, `--load-extension=dist`, demo at `http://127.0.0.1:8731/checkout`, panel at `chrome-extension://<id>/<side_panel.path>?tabId=…`, `PEEKABOO_ARTIFACT_DIR` for screenshots.
- Branded Chrome ignores `--load-extension`; keep Playwright's bundled Chromium and headed + xvfb.
- Mock all tracker HTTP. Never commit credentials.
- For new UI, add `data-testid`s consistent with the existing ones (`panel`, `thumbnails`, `console-list`, `network-list`, `save-report`, `history`, and others).
- Conventional commits: `feat(integrations): …`, `feat(templates): …`, `fix(pdf): lazy-load Devanagari font`, and so on.
- If a change needs a new **required** permission, stop and document why it cannot be optional; prefer optional + runtime request.

---

## 11. Commands

```bash
npm install
npx playwright install chromium   # once
npm run dev                       # Vite dev build; load dist/ unpacked in Chrome
npm run demo                      # demo site on http://127.0.0.1:8731
npm run build                     # typecheck + build dist/ + release zip
xvfb-run -a npx playwright test   # e2e (on a desktop you can omit xvfb-run)
```

After CI exists: push a branch, wait for Actions, and only merge when the workflow is green.

---

*Peekaboo Phase 2 plan — for Kiro and the RK TechLab repo. Local-first, no server, tokens stay on the device.*
