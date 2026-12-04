# Contributing

Peekaboo is a local-first Manifest V3 extension. Changes should keep reports on the device and the bundle small.

## Setup

```bash
npm install
npm run dev
```

Load `dist/` as an unpacked extension while `npm run dev` is running. In another terminal:

```bash
npm run demo
```

Open `http://127.0.0.1:8731/checkout`, then refresh the tab so the capture hook is installed at document start.

## Checks

```bash
npm test
```

That typechecks, builds the extension, writes `release/peekaboo-<version>.zip`, and runs the Playwright suite against the demo page. Install the test browser once with `npx playwright install chromium`. Branded Chrome ignores the command-line extension flag the tests use; day-to-day development still loads `dist/` from `chrome://extensions`.

`npm run build` on its own is the Chrome Web Store artifact: the zip contains the contents of `dist/` with `manifest.json` at the root.

### CI and headed tests

The Playwright suite loads the unpacked extension, which needs headed Chromium. On a desktop run `npx playwright test`. On Linux CI (`.github/workflows/ci.yml`) it runs as `xvfb-run -a npx playwright test` after `npx playwright install chromium --with-deps`. A `v*` tag attaches the built zip to a GitHub Release. Tracker tests mock every host with `context.route`; never point a test at a live API or commit a token.

### Site and store images

`npm run site` builds `site-dist/` (landing page + privacy page generated from `PRIVACY.md`). `.github/workflows/pages.yml` deploys it on pushes to main once Pages is enabled with "GitHub Actions" as the source. `npm run build && npm run store-shots` regenerates `docs/store/*.png`.

## Conventions

- Conventional commits (`feat`, `fix`, `chore`, `docs`, `refactor`, `test`).
- TypeScript, Preact, and Tailwind. Don't add a second UI kit.
- Lazy-load heavy export code (`pdf-lib`, `fflate`) so opening the panel stays light.
- Do not add network calls, telemetry, accounts, or a backend.
- Do not record password or card values. If you touch the capture hook, extend the Playwright checks that a typed secret never appears in the report.
- Keep new permissions out unless the README and `PRIVACY.md` explain them.

## Pull requests

Prefer a small change with a clear purpose. Update the README when behavior that testers rely on changes.
