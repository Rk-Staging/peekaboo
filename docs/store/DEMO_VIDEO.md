# Demo video shot list (RK TechLab YouTube, 90 to 120 seconds)

Setup before filming: `npm run build`, load `dist/` unpacked in Chrome, `npm run demo`, open `http://127.0.0.1:8731/checkout`. In Settings add a Staging banner for `127.0.0.1:8731/*` and connect GitHub to a throwaway repository with a fine-grained token (Issues read/write, gist). Use a clean Chrome profile with no other extensions. Screen 1920x1080, browser zoom 125 %.

| # | Time | Shot | On screen / voice |
| --- | --- | --- | --- |
| 1 | 0:00 to 0:05 | Title card: promo tile (`docs/store/promo-440x280.png`) scaled up | "Peekaboo: local-first bug capture" |
| 2 | 0:05 to 0:10 | The demo checkout with the amber STAGING ribbon; click **Try payment again**, the red error appears | "A payment fails on staging." |
| 3 | 0:10 to 0:30 | Press **Alt+Shift+S** (badge shows OK), click the Peekaboo icon. In Annotation: **Redact** the token text, drop **Marker** 1 and 2, **Crop** to the form, Undo then Redo | "One shortcut. Redact secrets, number the steps, crop." |
| 4 | 0:30 to 0:45 | Scroll the panel: steps already filled ("Entered a password in CVC", value masked), Console card with the error, Network card: 200 green, 500 and 404 red | "Steps, console and network are already there. Passwords never are." |
| 5 | 0:45 to 0:55 | **Export HTML**, double-click the file, it opens offline with the screenshot | "One file a developer can open anywhere." |
| 6 | 0:55 to 1:10 | **Save report**, History, open it, **Send to…** GitHub, **Create**: "Created #N", click **Open**, the issue and the gist link show in GitHub | "Or send it to your own tracker with your own token." |
| 7 | 1:10 to 1:25 | Settings, Connections (token field masked), then the privacy page | "No account. Nothing is uploaded until you say so. The token stays in your browser." |
| 8 | 1:25 to 1:40 | GitHub repository page, star button; Web Store page (when live) | "Free and open source. Install it, and star it on GitHub." |

Optional, only with a short on-screen example: a report title in Hindi exported to PDF (shot 5b, 8 s).

Do not show a real token, a real customer site, or a private repository. Blur the gist URL if the repository is private.
