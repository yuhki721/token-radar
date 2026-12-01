# {repo}

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/{owner}/{repo}/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/{owner}/{repo}/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar. It reads a frozen DefiLlama snapshot of every tracked protocol, picks out protocols that have no token yet (excluding wrapped or staked derivatives, versioned duplicates, bridges, liquid staking and exchanges), and ranks them by an implied value: what the protocol might be worth if it launched a token. Every watchlist protocol is always on the board, followed by the largest rankable protocols below the TVL floor, up to 200 rows. Each row carries a six-step farm plan that uses only what the snapshot knows and never states a yield or a launch date.

The model is deliberately simple and fully visible. For protocols that already have a token it computes market cap divided by TVL, takes the per-category median (shrunk toward the global median when a category has few comparables), caps outliers at the 99th percentile, and multiplies the protocol's TVL by that multiple and by three haircuts for age, TVL stability and chain concentration. The range is the interquartile band. All constants are exported from `lib/model.ts` and printed in the dashboard's Method section and in each row's `basis`.

The dashboard is a static, offline page: a sortable, filterable board (filters can be linked through the URL hash), a detail view with the estimate, range, basis and the full farm plan, and the Method section. Implied values are model estimates from a frozen DefiLlama snapshot. They are not prices, predictions or financial advice. This entry was researched, written and tested by an AI agent (Claude) working in a recorded session, under a human's direction and review.

## Run it

Requires Node.js 22.18 or later. There is no install step and no dependency.

```
node main.ts --input <dir-or-file>
```

`--input` is a snapshot file, or a directory containing `snapshot.json` (default `/input`). The program writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` to `/output`, or to `$MAKEFUN_OUTPUT_DIR` (or `--output <dir>`). Open the generated `dashboard/index.html` in a browser; it reads `../data.js` and needs no network.

`scripts/shoot.mjs` regenerates the three screenshots in `screenshots/` and needs a Chromium binary (`node scripts/shoot.mjs [path-to-chromium]`).

---
<sub>Entered on [make.fun](https://make.fun/?ref={referral_code}&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
