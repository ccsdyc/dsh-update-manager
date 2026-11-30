# dsh update manager

English | [中文](README.zh.md)

A DSH bundle that adds a **Versions** page to the left navigation. One panel
upgrades the global npm install, installs or deletes npx copies, installs the
official desktop client, restarts DSH on a chosen install, puts a launcher on
the Desktop, and marks available updates in the sidebar.

## Installation

All three paths end the same way: **restart DSH** (the Host half is imported
once at boot) and, if the CLI only added the dependency, enable the bundle on
the Plugins page.

### npm

```powershell
dsh plugin --profile web add dsh-update-manager
```

### Git

```powershell
dsh plugin --profile web add "git+https://github.com/ccsdyc/dsh-update-manager.git#<commit-or-tag>"
```

### Local zip

A zip only carries the folder; the included installer registers it in a profile.

1. Extract the folder anywhere, for example `D:\dsh\dsh-update-manager`.
2. Quit DSH completely.
3. Windows: double-click `install.cmd`; macOS/Linux: `sh install.sh`.
4. Start DSH and refresh the page.

The installer locates `%DSH_HOME%` (or `~/.dsh`) and the `web` profile, finds
`dsh` on PATH or in the npx cache, then runs
`dsh plugin --profile web add link:<folder>`; without a CLI it links the folder
directly (`--no-cli` forces that). It backs the profile's `package.json` up to
`package.json.dshvm-backup`. Options: `--profile <name>`, `--dsh <path>`,
`--dry-run`, `--no-cli`.

## The panel

A segmented switcher holds three areas and only the open one renders. The area
this process runs from comes first, then npm, npx, desktop:

| Area | Contents |
|---|---|
| npm | the globally installed `@deepseek-ai/dsh`: upgrade only, never delete |
| npx | the newest rc and alpha, then every other installed copy: install, upgrade, delete |
| desktop | the official desktop client: installed and published versions, installer facts, one-click install |

A status line separates what an area **runs** from what it merely has installed.
The running version is read from the package that owns `process.argv[1]` when the
Host loads — never from the newest copy on disk. An npx upgrade installs side by
side and leaves the process alone, so the line can read
`running 0.2.2-alpha.2 · newest installed 0.2.2-alpha.3` and offer a restart onto
the newer copy.

Each CLI area shows two rows: the newest published **rc** and the newest
published **alpha**. Rows are judged per channel — an installed alpha never hides
a newer rc, and the rc row never reports the alpha version as its own. The npm
area also names the directory behind each channel, marks the copy this process
booted from as `running`, and reports how many global installs exist when more
than one npm prefix holds a copy; an upgrade replaces only the one it targets.

## Upgrading

- npm: `npm install --global @deepseek-ai/dsh@<version>`
- npx: `npx --yes @deepseek-ai/dsh@<version> --version` fills the npx cache and
  exits without starting a server; the previous copy stays and moves to the
  other-installed list.

Both run with the running node's bin directory and the usual npm locations
prepended to `PATH`, so a macOS desktop app launched from Finder still finds a
Homebrew or nvm npm.

A blocking overlay names the target version and says whether a restart follows.
One upgrade runs at a time, versions are validated against the registry before
they reach a shell, and each install is bounded to 15 minutes. A failure shows
the single line that explains it — a Node fatal error keeps `FATAL ERROR: …`
first and its native stack last, so a tail is useless — and points at the log.

An upgrade owns the install directory until `npm install --global` exits: npm
writes the package and launcher long before the dependency tree, so the Host
refuses to restart mid-install (`error: 'upgrading'`) and refuses to launch a
version whose `node_modules` still misses a declared dependency
(`error: 'install-incomplete'`). The list route reports the running install as
`runtime.upgrading`, so a page reloaded mid-install stays blocked and polls.

Upgrading the install this process runs from takes effect only after a restart,
so the panel confirms first and then restarts automatically.

## Restarting

Restart is offered for CLI launches only (npx and npm) and only when the launcher
provided `ctx.appExit`; the desktop app is never restarted this way. The Host:

1. spawns a detached helper with this process's PID, working directory, and
   launcher arguments;
2. answers the request, then calls `ctx.appExit(0)`;
3. the helper waits for the PID to disappear (20 s, then terminates it), waits
   one second, and launches the target's `lib/bin.js` with the same arguments —
   `--no-open` is appended for the web profile so no second tab opens;
4. the page polls the list route and reloads only when the target version is
   reported by a new PID. After two minutes the overlay shows the log path.

The helper retries a launch that exits inside its probe window with growing gaps
(1, 2, 4, 8, 15, then 30 s) for up to two minutes, so a closing port or a still
unpacking dependency tree does not leave the machine without a server. Sessions
persist; agent turns and background jobs running at that moment are interrupted.

The helper is a generated `restart-helper.js` next to the log, not an inline
`node -e` script that endpoint security tends to treat as a loader. The Host
writes its own lines into the same log around every attempt — refusal reason,
planned command, helper PID — so a helper blocked or killed before its first
write still leaves a trace.

## Logs

| File | Content |
|---|---|
| `restart.log` (or `dsh-update-manager-restart.log` when `DSH_HOME` is set) | Host restart decisions, helper messages, and the new server's output |
| `upgrade-<version>-<time>.log` | the complete output of a failed upgrade; the newest 20 are kept |

Location: `%LOCALAPPDATA%\dsh-update-manager\` on Windows,
`~/Library/Logs/dsh-update-manager/` on macOS,
`~/.local/state/dsh-update-manager/` on Linux; a set `DSH_HOME` puts them in
`$DSH_HOME/logs`.

## Deleting and protection

- An installed npx row removes its `_npx/<hash>` directory **and** its cache
  entries; a cache-only row removes only its cache entries.
- Cache removal deletes the matching index lines, then a content blob only when
  no remaining index entry references that integrity (blobs are content
  addressed and may be shared). An unreadable or unwritable index file stops
  blob collection entirely.
- Never deletable: the version this process booted from, and the npm area as a
  whole. The newest npx copy is protected only while npm has no install; once
  npm holds a copy it is a spare, and the channel row offers the same action.
- Every action asks for confirmation and reports the released bytes.

## Update marker

A red **new** after the sidebar label and a red dot on the matching tab while an
update exists. Each area compares its published version with the installed copy:
npm and npx use the newest registry rc/alpha, desktop parses the installer's
`Content-Disposition` file name. The check runs at load and hourly. Opening a tab
acknowledges its published version (kept in `localStorage` under
`dsh-update-manager:dismissed`) and a newer release lights it again. Install and
delete actions re-run the check immediately.

## Desktop client

Installer URLs are fixed and carry no version in the path:

- Windows: `https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe`
- macOS Apple Silicon: `https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg`
- macOS Intel: `https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg`

The published version is parsed from the `Content-Disposition` file name — the
current Intel DMG returns none, so that platform shows "latest version
unavailable" and lights no dot; size and date come from a `HEAD` request. The
installed version is read from the Windows uninstall registry or, on macOS, from
`CFBundleShortVersionString` in `/Applications` and `~/Applications` (`plutil`
for a binary plist). An x64 node under Rosetta still selects the ARM64 image.

Installing is two steps and never silent: pick a folder with the Host-native
picker (cancelling stops everything), then the Host downloads the installer
there and launches it. Only `download.deepseek.com` and the fixed URLs are
accepted; a failed download deletes its partial file.

## Desktop shortcut

The toolbar button writes a launcher that follows **how this session started**,
not what happens to be installed: an npx run gets an npx launcher even when the
desktop exe exists. Detection reads the process arguments; the fallbacks are the
desktop client, the global npm install, then an installed npx copy.

On Windows the target is the desktop exe, `%APPDATA%\npm\dsh.cmd`, or an npx
`.bin\dsh.cmd`; PowerShell with `-NoExit` and `-EncodedCommand` is preferred so
paths and startup errors survive quoting. On macOS a CLI install gets a
`.command` script and the desktop client an `.app` symlink. The Windows icon is
copied to `%LOCALAPPDATA%\dsh-update-manager\shortcut.ico` before the `.lnk` is
written, because Explorer refuses the workspace copy's low integrity label, and
`SHChangeNotify` makes it re-read that icon. Writing is idempotent; the button
refuses when nothing is installed or the Desktop folder is missing.

## Language

The panel picks Chinese for mainland-China time zones and English for everything
else, Hong Kong and Macau included; the header toggle overrides that and is kept
in `localStorage`. It does not follow the application locale.

## Tips

A button at the foot opens the tip dialog: the Chinese panel shows the shipped
WeChat QR code (`assets/dashang.jpg` served at `/dsh-versions/tip-qrcode`), the
English panel opens `https://paypal.me/ccsdyc` in a new tab.

## What it scans

Every existing npm cache root (`npm_config_cache`, `%LOCALAPPDATA%\npm-cache`,
`%APPDATA%\npm-cache`, `~/.npm`):

- `_npx/<hash>/package.json` — installed version, directory footprint, and the
  install's last-modified time.
- `_cacache/index-v5` — every `@deepseek-ai/dsh` and `@deepseek-ai/dsh-*` tarball
  entry, aggregated per version, including copies whose `_npx` directory was
  removed by hand (shown as cache only).
- Global installs are the npm area: `%APPDATA%\npm\node_modules`,
  `%LOCALAPPDATA%\npm\node_modules`, the running node's prefix,
  `/usr/local`, `~/.npm-global`, and the nvm/nodebrew/Volta/asdf/fnm roots;
  macOS also checks `/opt/homebrew/lib/node_modules`.

Published versions come from the configured registry (`npm_config_registry`,
then `~/.npmrc`, then the public default), fetched as the abbreviated packument
and cached for five minutes. "Newest rc" and "newest alpha" are the highest
semver per channel, so they follow the registry rather than `dist-tags`.

## Supported DSH versions

The fence is chosen once at load from the shape the running DSH exposes:

| DSH release | Route admission | Plugin behaviour |
|---|---|---|
| 0.2.0-rc.2 – 0.2.2-rc.5 | the handler calls `connection.requestRejection`, which returns a status or `undefined` | calls it before any handler logic |
| 0.2.3-alpha.1 and newer | the WebServer admits before dispatch (`webserver/authorize` → `connection.admit`); `requestRejection` is gone | skips the fence |

Checked against the published packages: the break belongs to **0.2.3-alpha.1**,
not alpha.2. A carrier exposing neither method runs without the fence instead of
answering 400.

## Transport and packaging

The Host registers these routes on the composition's `webServer`, each behind the
carrier's trust fence: `/dsh-versions/list`, `/dsh-versions/sizes`,
`/dsh-versions/registry`, `/dsh-versions/upgrade`, `/dsh-versions/restart`,
`/dsh-versions/delete`, `/dsh-versions/desktop`, `/dsh-versions/desktop/install`,
`/dsh-versions/shortcut`, `/dsh-versions/tip-qrcode`. The Client half calls them
with same-origin `fetch`. The list carries `runtime` (kind, booted version, PID,
whether a restart is possible, the upgrade in flight) and returns before sizes
are measured, so the panel paints in about a second on a cold cache.

The package is self-contained: Node built-ins only, no npm dependencies, every
runtime asset inside `files` and resolved from the module URL, so a copied folder
works anywhere. `dev/` and `tools/` ship in the zip but not in the npm package.

A self-hosted market index can be generated from the package:

```powershell
node tools/make-market-index.mjs --version 1.3.0 --out market/index.json
```

Add `--source git --repo https://github.com/ccsdyc/dsh-update-manager
--commit <sha>` for a commit-pinned Git entry, plus `--path <subdir>` when the
plugin is not at the repository root. Runtime requirements: a compatible DSH,
`npm`/`npx`, PowerShell on Windows, `plutil`/`open` on macOS, and network access
for the registry and the desktop download.

## Development

- `dev/probe-delete.mjs`, `dev/probe-status.mjs` — deletion rules (including the
  npm-covers-npx rule) and the rendered panel.
- `dev/probe-restart.mjs`, `dev/probe-restart-guard.mjs`,
  `dev/probe-failure-log.mjs` — launch plan, upgrade/restart guards, the helper's
  retry budget, the generated helper, and the upgrade failure log.
- `dev/probe-macos.mjs`, `dev/probe-shortcut.mjs`, `dev/probe-tabs.mjs`,
  `dev/probe-dots.mjs`, `dev/probe-tip.mjs`, `dev/probe-connection-fence.mjs`,
  `dev/probe-render.mjs` — platform decisions, launcher, tab and dot rules, tip
  route, trust fence, render smoke test.
- `dev/check-locales.mjs` — `zh`/`en` key parity.

Host code is imported once per process: a changed `index.js` needs a DSH restart,
while a page refresh only reloads the browser half.
