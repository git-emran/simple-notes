# Writr CLI & TUI Guide

`writr` is the independent, Electron-free terminal companion to **Writer** (Simple Notes). Both the desktop application and `writr` read and write the exact same Markdown notes, Kanban boards, note metadata, and workspace configuration.

---

## Installation & Distribution

### 1. npm / npx (Node.js >= 18)
From source workspace:
```bash
npm --prefix packages/core run build
npm --prefix apps/terminal run build
npm link --workspace=apps/terminal
```
Or install directly as an npm package once published:
```bash
npm install -g @writr/terminal
```

### 2. Standalone Executable (Bun `>= 1.3`, zero Node/Electron required)
Compile a self-contained native binary:
```bash
cd apps/terminal
npm run build:standalone
./dist/writr --help
```
Cross-compilation targets supported by `bun build --compile`:
- `bun-darwin-arm64`, `bun-darwin-x64`
- `bun-linux-x64`, `bun-linux-arm64`
- `bun-windows-x64`

### 3. Homebrew / Linux / Windows
- **macOS (Homebrew):** Distribute prebuilt tarball + formula pointing `bin.install "writr"` to the compiled executable or Node CLI tarball (`depends_on "node"`).
- **Linux:** Distribute via npm (`npm i -g @writr/terminal`), standalone binary tarball under `/usr/local/bin/writr`, or `.deb`/AUR wrapping either.
- **Windows:** Supported via `npm i -g @writr/terminal` (PowerShell/CMD/Windows Terminal) or standalone `writr.exe`; external editor defaults to `notepad` when `$EDITOR`/`$VISUAL` is unset.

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

Run `writr --help` at any time. All commands support `--json` for machine-readable output and `--vault <path>`.

### Notes
```bash
writr notes list
writr notes create "Project Ideas"
writr notes create "Piped Note" < draft.md
writr notes show "Project Ideas"
writr notes edit "Project Ideas"               # opens $EDITOR or reads stdin / --content
writr notes delete "Project Ideas"
writr notes search "typescript" --status active --tag core
writr notes daily
writr notes status "Project Ideas" active      # active | "on hold" | completed | dropped | clear
writr notes tag "Project Ideas" roadmap
```

### Kanban Boards & Tasks
```bash
writr boards list
writr boards create "Development"
writr boards switch "Development"
writr boards add-column "Review" --board "Development"

writr tasks list --board "Development"
writr tasks create "Implement authentication" --board "Development" --priority high
writr tasks move <task-id> --column done
writr tasks update <task-id> --complete --priority medium
writr tasks delete <task-id>
```

### Workspaces
```bash
writr workspace list
writr workspace current
writr workspace add personal ~/Notes/Personal
writr workspace switch personal
writr workspace switch default
writr workspace remove personal
```

### Exit Codes
* `0`: Success
* `1`: Unexpected runtime or I/O error
* `2`: Invalid CLI syntax or validation error
* `3`: Resource not found (note, board, column, task, workspace)
* `4`: Optimistic concurrency conflict (file modified externally before write)
* `5`: Path escapes vault boundary (`PathOutsideRootError`)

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
  Pushing tag `v*` triggers [release.yml](file:///Users/emranhossain/portfolio-projects/simple-notes/.github/workflows/release.yml), which runs `npm run verify`, builds Desktop installers (macOS, Windows, Linux) AND compiles standalone `writr` binaries + `@writr/terminal` npm tarball into the GitHub Release.
