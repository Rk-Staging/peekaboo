---
inclusion: always
---

# Peekaboo — Project Plan (Kiro spec / steering doc)

> Use this file as the single source of truth when continuing the project in Kiro. Section 9 lists the next tasks in order. Read sections 1–7 first for context.

## 1. Vision

**Peekaboo** is a free, open-source (MIT), local-first Chrome extension (Manifest V3) that lets any software tester capture and report a bug in one click on **any website**. It is a free alternative to Jam, Marker.io, BugHerd, Usersnap and Bird Eats Bug.

Principles (do not break these):
- **Local-first.** No server, no account, no telemetry. Reports live in IndexedDB on the user's device. Export is a download (Markdown / PDF / ZIP), or later a push to the user's *own* Jira/GitHub/Trello with their own token.
- **Generic.** No company- or product-specific wording or logic. Works on any http/https site.
- **Simple enough for daily use.** One click → panel opens → capture → annotate → save/export.
- **Colorful and friendly.** Purple-to-orange gradient header, bug mascot, Nunito font. UI mockup: `docs/mockups/peekaboo-mockup.jpg` (AI-generated, so ignore garbled text like "Attactition" = "Annotation"; severity is single-select).
- **Small and fast.** Preact (not React), heavy parts lazy-loaded (PDF, ZIP, recording).

## 2. Who it is for

- Manual QA / software testers who file many bugs a day and want evidence (screenshot, steps, console, network) without paying per seat.
- Developers who want to attach a reproducible report to a ticket.
- Freelancers/small teams that cannot justify Jam / Marker.io pricing.

## 3. Architecture

Chrome MV3 extension with four runtime pieces:

| Piece | File(s) | Role |
| --- | --- | --- |
| Service worker | `src/background/index.ts` | Opens the side panel on toolbar-icon click. On request (`peekaboo:inject`) injects the content scripts into tabs that were already open. |
| Main-world hook | `src/injected/hook.iife.ts` (`world: MAIN`, `document_start`) | Hooks `console.*`, `window.onerror`, `unhandledrejection`, `fetch`, `XMLHttpRequest`. Stores a bounded buffer in a hidden `#peekaboo-buffer` element (the only bridge to the isolated world). Redacts token/password-like query params and URL credentials. Records metadata only — no bodies, cookies or storage. |
| Content script | `src/content/index.iife.ts` (isolated world, `document_start`) | Records clicks, inputs and navigation as numbered, human-readable **steps**. Password / hidden / card-like inputs are masked ("Entered a password in …"). Reads the hook buffer, page metrics and environment info for the panel. |
| Side panel (Preact) | `src/sidepanel/*` | The whole UI: capture buttons, annotator, steps editor, console/network/browser cards, report form, history, exports. |

Supporting libraries (`src/lib`, `src/shared`):
- `capture.ts` — `chrome.tabs.captureVisibleTab`; full-page = scroll + stitch (hides fixed bars after first slice; stops after ~12 viewports).
- `sidepanel/recording.ts` — tab recording via `chrome.tabCapture.getMediaStreamId` + `MediaRecorder` (WebM), 30 s / 60 s limit, optional "keep latest clip" rolling mode.
- `annotate.ts` / `sidepanel/annotator.tsx` — canvas annotation: pen, arrow, rectangle, blur/redact, text, undo. Shapes stored in relative coordinates.
- `db.ts` — IndexedDB: media blobs, per-tab drafts, saved reports, 14-day draft pruning.
- `shared/markdown.ts`, `format.ts` — Markdown report and formatting helpers.
- `pdf.ts` (pdf-lib, lazy), `zip-report.ts` (fflate, lazy) — PDF and ZIP (report.md, JSON logs, screenshots, video).

Data flow: page → main-world hook → hidden DOM buffer → content script → side panel (via `chrome.tabs.sendMessage` / DOM read) → IndexedDB → export download.

Key technical decision: both content scripts are built as **IIFE bundles** (`*.iife.ts`, built by the CRXJS `content-scripts-iife` step) so they run synchronously at `document_start`. CRXJS normally wraps content scripts in an async dynamic-import loader, which could finish after the page's first scripts (and the DOMContentLoaded 'open' step) had already run. The MAIN-world hook and the isolated content script are both IIFE now.

## 4. Stack

TypeScript 7 · Preact 11 · Vite 6 + `@crxjs/vite-plugin` 3 · Tailwind 4 (`@tailwindcss/vite`) · `@fontsource/nunito` · `pdf-lib` · `fflate` · Playwright (`@playwright/test`) · `@resvg/resvg-js` (icon generation script). Node ≥ 20, Chrome ≥ 116.

Rust/WASM is **not** used. Only consider it later if video compression or similar heavy work needs it.

## 5. Folder structure

```
peekaboo/
├─ manifest.config.ts        # MV3 manifest (CRXJS defineManifest)
├─ vite.config.ts  tsconfig.json  playwright.config.ts
├─ package.json  package-lock.json
├─ scripts/
│  ├─ make-icons.mjs         # generates PNG icons + mascot.svg (runs in prebuild)
│  └─ zip-dist.mjs           # dist/ -> release/peekaboo-<version>.zip
├─ demo/
│  ├─ server.mjs             # local demo site on http://127.0.0.1:8731
│  └─ checkout.html          # logs a payment error + 2 failing fetches for testing
├─ src/
│  ├─ background/index.ts
│  ├─ content/index.iife.ts
│  ├─ injected/hook.iife.ts
│  ├─ lib/                   # annotate, capture, db, pdf, zip-report
│  ├─ shared/                # types, format, markdown
│  ├─ sidepanel/             # index.html, main.tsx, app.tsx, annotator.tsx,
│  │                         # recording.ts, icons.tsx, mascot.tsx, styles.css
│  └─ assets/icons/          # generated PNGs (committed)
├─ tests/extension.spec.ts   # Playwright e2e against the built extension
├─ docs/{mockups,screenshots}
├─ README.md  PRIVACY.md  CONTRIBUTING.md  LICENSE (MIT)  PROJECT_PLAN.md
└─ (generated, git-ignored) dist/  release/  test-results/
```

## 6. Status of V1

### Done (builds and passes tests)
- Visible-tab screenshot, full-page screenshot, tab recording (WebM, 30/60 s, rolling mode).
- Annotation editor: pen, arrow, rectangle, blur/redact, text, undo.
- Console logs / errors / unhandled rejections; `fetch` + XHR metadata (method, URL, status, duration, failed flag).
- Browser / OS / viewport / URL environment info.
- Auto steps from clicks, inputs, navigation; passwords and card-like fields masked.
- Report form: title, steps, expected, actual, single-select severity (Low / Medium / High / Critical).
- Export: Copy Markdown, PDF, ZIP. History of saved reports with delete. Drafts per tab.
- Content scripts already switched to synchronous IIFE bundles (see §3).
- Docs: README, PRIVACY, CONTRIBUTING, MIT LICENSE. Demo site. Colorful UI matching the mockup.
- Verified on 2026-12-02 in a fresh checkout: `npm install`, `npm run build` (typecheck + build + release zip, 381 KB) and `xvfb-run npx playwright test` (4/4 pass: panel opens, console + network capture, steps with password masking, Markdown report saved).

### Known issues / unfinished (fix first — see §9)
1. **Screenshot capture is not verified end to end.** In the last Playwright probe the panel was opened as a normal tab and `chrome.tabs.captureVisibleTab` failed with *"Either the '<all_urls>' or 'activeTab' permission is required."* Likely a test-harness artifact (`activeTab` is only granted when the user clicks the toolbar icon), but real use must be confirmed. Candidate fix: change `host_permissions` to `["<all_urls>"]` (content scripts stay limited to http/https via `matches`), then update README and PRIVACY. Prefer keeping `activeTab` only if real-Chrome manual testing proves it works across tab switches.
2. **The e2e suite has no screenshot / full-page / recording / PDF / ZIP test.** Add them (use `--use-fake-ui-for-media-stream` etc. for recording; assert ZIP contents with `fflate.unzipSync`).
3. **Recording limits:** current tab only; rolling mode keeps whole clips, not a frame-accurate trim; side panel must stay open while recording (move to an offscreen document to remove this).
4. **Full-page capture** skips very tall pages after ~12 viewports and only covers visible width; sticky/fixed elements can still appear on the first slice.
5. **Hook only sees pages loaded after the extension.** Already-open tabs need a refresh (or the panel's "Start capturing", which loses earlier logs).
6. **Branded Chrome ignores `--load-extension`**, so Playwright uses bundled Chromium (`npx playwright install chromium`); tests are headed (`headless:false`), so run under `xvfb-run` on CI.
7. Test screenshots now go to `test-results/screenshots/` (override with `PEEKABOO_ARTIFACT_DIR`); the original wrote to a cloud-agent path.
8. `package.json` pins were generated by `npm install` of latest versions on 2026-12-02 — keep `package-lock.json` committed.
9. No lint/format config yet; no CI workflow yet.
10. Chrome Web Store assets not made (screenshots 1280×800, promo tile, store description).

## 7. Quality bar / rules for any change
- No network calls, telemetry, accounts or backend in core. V2/V3 integrations only talk to the user's own services with the user's own token, stored in `chrome.storage.local`, and must be opt-in.
- Never record password/card values. Any change to the hook or content script must keep (or extend) the Playwright check that a typed secret never appears in the report.
- Every new permission must be explained in README and PRIVACY.md.
- Keep Preact + Tailwind only; lazy-load heavy code; keep the zip small (currently ~381 KB).
- Conventional commits. `npm run build` and the Playwright suite must pass before merging.

## 8. Roadmap

### V2 (≈3–4 weeks part-time) — "Send it where the team works"
- **Export to Jira** (REST v3, user's site URL + email + API token), **GitHub Issues** (fine-grained PAT; upload screenshots as issue attachments/gist or link), **Trello** (key + token; card with attachments). Settings page with test-connection button; tokens never leave the device except to that service.
- **Customizable report templates:** user-editable Markdown templates with placeholders (`{{title}}`, `{{steps}}`, `{{expected}}`, `{{actual}}`, `{{severity}}`, `{{env}}`, `{{console}}`, `{{network}}`), multiple saved templates, default per site.
- **Staging / production banner:** user defines URL patterns → colored ribbon injected on matching pages (e.g. red PROD, amber STAGING), and the environment label is added to the report.
- Move recording to an offscreen document so the panel can close during recording.
- Optional: save to Google Drive (user's own account) and share a link.
- Options page, keyboard shortcuts, dark mode.

### V3 (≈4–6 weeks) — "Reports → automation"
- **Export recorded steps as test scripts:** Playwright, Selenium, Cypress × TypeScript, Java, Python. Requires upgrading the step recorder to capture robust selectors (`data-testid` > id > role+name > CSS), actions (click, type, select, navigate, assert) and waits; generate code from a typed step model with one template per framework/language; unit-test generators.
- **Optional AI helpers** (off by default): draft a title / summary / repro steps / severity from the captured data using the user's own key (OpenAI, Gemini) or a local model (Ollama at `http://localhost:11434`). Send redacted data only, show exactly what will be sent, never send screenshots unless the user opts in.
- Smarter recording (rolling last-N seconds with true trimming, mic note), session replay-lite (DOM event timeline), duplicate detection locally.
- Pro tier / sponsors idea (optional): hosted sync is **out of scope** for the free core.

## 9. Next tasks (do in this order)

1. `npm install && npm run build && xvfb-run npx playwright test` — confirm green baseline.
2. Load `dist/` unpacked in real Chrome; manually test screenshot, full-page, recording, annotate, PDF, ZIP on 3 real sites. Decide on the `<all_urls>` permission question (issue 1). Update README + PRIVACY if permissions change.
3. Add Playwright tests for screenshot, full-page, PDF and ZIP (issue 2).
4. Add ESLint + Prettier and a GitHub Actions workflow (install, build, `xvfb-run playwright test`, upload `release/*.zip`).
5. Create Chrome Web Store assets (5 screenshots 1280×800, 440×280 promo tile, 128 icon exists, short + long description, privacy policy URL).
6. Publish (§10), then start V2.

## 10. Publishing steps

**GitHub (free)**
1. Create public repo (e.g. `Rk-Staging/peekaboo`), push this folder (`git init && git add . && git commit -m "feat: Peekaboo v1" && git branch -M main && git remote add origin <url> && git push -u origin main`).
2. Add topics (`chrome-extension`, `qa`, `bug-reporting`, `manifest-v3`), enable Issues, add screenshots to the README, tag `v1.0.0`, attach `release/peekaboo-1.0.0.zip` to a GitHub Release.
3. Optional: GitHub Pages for a landing page and a hosted PRIVACY page (the Web Store requires a privacy-policy URL).

**Chrome Web Store** (one-time US$5 ≈ ₹450 developer fee; the listing also installs in Edge and Brave)
1. Register at the Chrome Web Store Developer Dashboard and pay the fee.
2. `npm run build` → upload `release/peekaboo-<version>.zip` (manifest.json at zip root).
3. Fill the listing: description, category (Developer Tools), screenshots, promo tile, privacy-policy URL, single-purpose statement, justification for each permission (host access, `tabCapture`, `scripting`, `unlimitedStorage`) and the "no data collected / no remote code" declarations.
4. Submit for review (typically a few days; broad host permissions may trigger extra review — the local-first story and PRIVACY.md help).
5. Optionally publish to Microsoft Edge Add-ons (free) with the same zip.

**Optional:** custom domain ≈ ₹800–1,500/year.

## 11. Commands cheat-sheet

```bash
npm install                      # deps
npx playwright install chromium  # once, for tests
npm run dev                      # Vite dev build (load dist/ unpacked)
npm run demo                     # demo site on :8731
npm run build                    # typecheck + build dist/ + release zip
xvfb-run -a npx playwright test  # e2e (headed Chromium; plain `npx playwright test` on a desktop)
```
