# soomfon-codex-usage

A tiny StreamDock plugin that shows your Codex (ChatGPT plan) rate-limit usage
on a key of a [Soomfon Stream Controller](https://soomfon.com/products/soomfon-stream-controller-se-with-6-macro-keys-dashboard-customizable-lcd-buttons-white)
(or any device running the compatible Soomfon/HotSpot/Mirabox Stream Controller
software).

The key rotates through three views every five minutes, or immediately when
pressed:

| 7d left | reset countdown | tokens all |
| --- | --- | --- |
| ![7d left demo](docs/demo-7d.png) | ![reset countdown demo](docs/demo-reset.png) | ![tokens total demo](docs/demo-tokens.png) |

- **7D LEFT** — remaining percentage in Codex's weekly window
- **RESET IN** — countdown to the weekly reset
- **TOKENS ALL** — lifetime token total in millions, matching the Codex usage page

## How it works

The plugin runs the installed `codex` CLI's local app server and asks it for
`account/rateLimits/read` and `account/usage/read`. The second endpoint supplies
the account token-activity total that Codex displays in its Usage page. The CLI
uses your existing Codex/ChatGPT login, so the plugin never reads your
credentials or needs an API key. A successful response is cached in
`%LOCALAPPDATA%\soomfon-codex-usage\rate-limit-cache.json`; if a refresh fails,
the most recent reading remains available and is marked stale after fifteen
minutes.

The controller key has no native small-text layout worth trusting, so the
plugin renders the slide into the image and pushes it with `setImage`.

## Setup

1. Install and sign in to the [Codex CLI](https://developers.openai.com/codex/cli/).
   The plugin detects Codex Desktop's bundled CLI automatically. If you use a
   different CLI installation, set `CODEX_BIN` to its full executable path
   before launching Stream Controller.
2. Copy `com.soomfoncodexusage.sdPlugin` into:
   `%APPDATA%\HotSpot\StreamDock\plugins\`
3. Install the plugin's dependency:
   ```
   cd com.soomfoncodexusage.sdPlugin\plugin
   npm install
   ```
4. Restart Stream Controller, then drag **Codex Usage** onto a key.

## Use

- The key refreshes when it appears and once per five-minute rotation.
- Press the key to move to the next slide; it also starts a background refresh.
- `n/a` means no successful Codex usage response is available yet.
- An asterisk means the displayed cache is older than fifteen minutes.
- Errors are recorded locally in `plugin/log.txt`; that runtime log is ignored
  by Git and is not part of the published project.

## Requirements

- Windows
- Stream Controller / StreamDock software with Node.js plugin support
- An installed, signed-in Codex CLI (`codex` command available to Stream
  Controller)

## License

MIT — see [LICENSE](LICENSE).
