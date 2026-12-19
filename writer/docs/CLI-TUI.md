# Writr CLI & TUI Guide

`writr` is the independent, Electron-free terminal companion to **Writer** (Simple Notes). Both the desktop application and `writr` read and write the exact same Markdown notes, Kanban boards, note metadata, and workspace configuration.

---

## Installation & Distribution

### 1. Standalone binary (recommended, no Node required)
Each GitHub Release ships `writr-<os>-<arch>` binaries plus `SHA256SUMS`.

```bash
# macOS / Linux
curl -fsSL https://github.com/<owner>/<repo>/releases/latest/download/install.sh | sh
# Windows (PowerShell)
irm https://github.com/<owner>/<repo>/releases/latest/download/install.ps1 | iex
```
The installers verify the SHA-256 checksum before installing and refuse on mismatch. Environment: `WRITR_VERSION`, `WRITR_INSTALL_DIR`, `WRITR_BASE_URL`; `WRITR_NO_MODIFY_PATH=1` (Windows) skips the PATH edit. Release builds stamp the repository into the scripts; an unstamped copy from the source tree refuses to run.

Targets: `linux-x64`, `linux-arm64`, `windows-x64`, `darwin-arm64`, `darwin-x64`. The darwin binaries are unsigned.

### 2. npm tarball (Node >= 22)
The release also attaches an npm tarball with `@writr/core` bundled in (single file `dist/writr.mjs`, no runtime dependencies, no Electron):
```bash
npm install -g ./writr-terminal-<version>.tgz
```
It is not published to the npm registry; the package name/scope is undecided.

### 3. From source
```bash
cd writer
npm ci --workspace=apps/terminal --workspace=packages/core --ignore-scripts   # CLI only, no Electron
npm run build:terminal
node apps/terminal/dist/writr.mjs --help
npm --prefix apps/terminal run build:standalone                               # needs Bun
```

---

## Data Locations & Workspace Discovery

`writr` uses the exact same locations as the Writer desktop application:

| Platform | Default Config Directory (`vault-config.json`) | Default Vault |
| :--- | :--- | :--- |
| **macOS** | `~/Library/Application Support/Writer/` | `~/Writr` |
| **Linux** | `$XDG_CONFIG_HOME/Writer/` or `~/.config/Writer/` | `~/Writr` |
| **Windows** | `%APPDATA%\Writer\` | `%USERPROFILE%\Writr` |

### Overrides (Precedence Order)
1. `--vault <path>` / `-V <path>` CLI flag (single invocation)
2. `WRITR_VAULT=<path>` environment variable
3. `customVaultPath` in `<configDir>/vault-config.json` (shared with Electron)
4. Default vault (`~/Writr`)

You can also override config directory via `WRITR_CONFIG_DIR=<dir>`.

### Shared Persistence Files Inside Vault
* **Notes & Folders:** Standard UTF-8 `.md` (and supported code/text) files directly in the active vault root.
* **Daily Notes:** `<vault>/Daily-Note/<day><ordinal> <Month>-<year>.md`
* **Kanban Boards & Tasks:** `<vault>/.writr/kanban.json`
* **Note Metadata (status, tag, pins):** `<vault>/.writr/metadata.json` (keyed by vault-relative paths; automatically hidden from Electron's tree explorer).

---

## CLI Reference

`writr --help` and `writr <command> --help` are authoritative. Global options: `-V, --vault <path>`, `-j, --json`, `--yes`, `--no-color`, `-v, --version`.

### Notes
```bash
writr notes list [--status <s>] [--tag <t>] [--pinned] | tree | path <id>
writr notes create "Project Ideas"             # body from --content, --stdin, or piped stdin
writr notes show "Project Ideas"
writr notes edit "Project Ideas"               # external editor (nvim/$EDITOR), or --content / --stdin
writr notes append "Project Ideas" --content "- more"
writr notes mv "a.md" "Folder/a.md"            # destination is vault-relative
writr notes cp "a.md"
writr notes mkdir "Folder/Sub"
writr notes canvas "Sketch"
writr notes pin|unpin "a.md"
writr notes delete "a.md"                      # moves to <vault>/.writr/trash
writr notes delete "a.md" --permanent --yes    # irreversible
writr notes search "typescript" --status active --tag core --limit 10
writr notes daily
writr notes status "a.md" active               # active | "on hold" | completed | dropped | clear
writr notes tag "a.md" roadmap
```

### Kanban
```bash
writr boards list | create <name> | switch <name> | delete <name>
writr boards add-column <title> --board <b> | rename-column | delete-column
writr tasks list|show|create|move|update|delete ...
```

### Workspaces, AI, config, completion
```bash
writr workspace list | current | add <name> <path> | switch <name> | remove <name>
writr ai models
writr ai run "summarize" --note a.md --append      # streams to stdout; --out <file> to write a file
writr ai chat --note a.md                          # interactive multi-turn REPL (/help, /note, /model, /save, /append, /clear, /exit)
writr config list | get <key> | set <key> <value> | unset <key>    # keys: ai.key, ai.model, editor (--reveal shows secrets)
writr completion bash|zsh|fish|powershell
```
Completion install examples: `writr completion bash > ~/.local/share/bash-completion/completions/writr`, `writr completion zsh > "${fpath[1]}/_writr"`, `writr completion powershell | Out-String | Invoke-Expression`.

### Deleting
Deletion is soft by default: items move to `<vault>/.writr/trash/<timestamp>-<name>` (hidden from the note tree). `--permanent` deletes for good. Destructive commands prompt in a terminal and **require `--yes` when non-interactive** (otherwise exit 2). The desktop app still uses the OS trash.

### stdin
Content is read from stdin with `--stdin`, or implicitly when stdin is a pipe or file (a 2 s first-byte grace period applies to slow producers). An interactive terminal is never read.

### Output and errors
stdout carries data, stderr carries diagnostics. With `--json`, successes are JSON on stdout and errors are `{"error": "<message>", "code": <exit code>}` on stderr. `writr --version --json` prints `{"version": "..."}`.

### Environment variables
| Variable | Purpose |
| :--- | :--- |
| `WRITR_VAULT` | Vault path (below `--vault`) |
| `WRITR_CONFIG_DIR` | Config directory override |
| `OPENROUTER_API_KEY` | AI key (takes precedence over `writr config set ai.key`) |
| `WRITR_AI_MODEL` | Default AI model (below `--model`) |
| `WRITR_AI_BASE_URL` | Alternative OpenRouter-compatible endpoint |

The CLI stores its own settings in `<configDir>/writr-cli.json` (mode 0600 on POSIX; plaintext on Windows). The desktop app's AI key lives in the browser profile and is not shared.

### Concurrency
Board and metadata changes are read-modify-write with an mtime check, an in-process queue, a short cross-process lock, and up to 8 retries with backoff. This is best effort: heavy contention can still end in exit code 4 (conflict), which is safe to retry. The desktop app saves whole Kanban snapshots and is still last-writer-wins.

### Exit Codes
* `0` Success
* `1` Unexpected runtime or I/O error
* `2` Invalid syntax, validation error, or confirmation required without `--yes`
* `3` Resource not found
* `4` Concurrency conflict
* `5` Path escapes the vault boundary

---

## TUI Keyboard Shortcuts

Launch with `writr` (in an interactive TTY) or `writr tui`.

Custom keybindings can be placed in `<configDir>/tui-keybindings.json`.

| Keys | Action |
| :--- | :--- |
| `1` / `2` / `3` / `4` | Switch between Notes, Kanban, Workspaces, Search |
| `j` / `k` or `↑` / `↓` | Move selection vertically |
| `h` / `l` or `←` / `→` | Navigate columns / collapse or expand folders |
| `Enter` | Open / select / switch |
| `n` | Create note / task / workspace |
| `e` | Edit selected note in `$EDITOR` (or edit task title in Kanban) |
| `r` | Read selected note in full-pane reader (`Esc` / `r` to go back) |
| `R` | Rename note (Notes view) |
| `s` / `p` / `Space` | Cycle note status / cycle task priority / toggle task complete |
| `m` | Move Kanban task between columns |
| `d` | Delete selected item (with confirmation) |
| `[` / `]` | Previous / next Kanban board |
| `/` | Search / filter |
| `Ctrl+P` or `:` | Open fuzzy Command Palette |
| `?` | Toggle Keyboard Shortcuts Help |
| `q` or `Ctrl+C` | Quit & restore terminal |

---

## Development & Release Pipeline

* **Single-command full verification (Desktop + Core + CLI + TUI):**
  ```bash
  npm run verify
  ```
* **Simultaneous Desktop + Terminal development:**
  * Terminal 1: `npm run dev` (Electron hot-reload)
  * Terminal 2: `npm run dev:terminal` (watches `@writr/core` + `@writr/terminal` TypeScript builds)
  * Terminal 3: `npm run writr` (runs CLI/TUI against the same vault)
* **Unified Release (bumps root, `@writr/terminal`, `version.ts`, and `package-lock.json` together):**
  ```bash
  npm run release -- patch --dry-run   # preview & verify
  npm run release -- patch --push      # verify, commit, tag vX.Y.Z, and push
  ```
  Pushing tag `v*` triggers `.github/workflows/release.yml`, which runs `npm run verify`, builds the desktop installers, builds and smoke-tests the `writr` binaries on native runners, and publishes them with `SHA256SUMS`, the install scripts and the npm tarball as a draft GitHub Release. Note: the TUI inside a compiled binary was verified on Windows only.
