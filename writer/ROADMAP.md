# Simple Notes (Writer) — CLI + TUI Roadmap

This roadmap tracks the incremental evolution of **Writer** into a multi-interface product (Electron desktop + `writr` CLI + `writr` TUI) backed by a shared domain core.

## Milestones

- [x] **Milestone 0 — Phase One Audit & Architectural Foundation**
  - Complete repository audit of Electron main/preload/renderer, persistence, Kanban, search, and build pipeline.
  - Initialize `ROADMAP.md`, technical decision log (`docs/adr/`), workspace layout, and automated test harness.

- [x] **Milestone 1 — Shared Application Core (`packages/core`)**
  - Extracted framework-free domain entities, validation, and normalizers (`Note`, `KanbanState`, `VaultConfigState`, `VaultMetadataState`).
  - Defined repository contracts (`NoteRepository`, `BoardRepository`, `MetadataRepository`, `WorkspaceRepository`).
  - Implemented filesystem-backed repositories with atomic writes, optimistic `expectedMtimeMs` conflict checks, and path sandboxing.
  - Implemented application services (`NotesService`, `BoardsService`, `WorkspaceService`, `SearchService`, `AiService`) and event bus / `VaultWatcher`.
  - Added 9 unit tests in `packages/core/test/`.

- [x] **Milestone 2 — Electron Integration & Persistence Consistency**
  - Wired `src/main/lib/*` and `src/main/index.ts` to `@writr/core` services while preserving existing desktop UX & IPC contracts.
  - Added IPC handlers + preload bridge for shared Kanban (`.writr/kanban.json`), Note Metadata (`.writr/metadata.json`), and Search.
  - Implemented one-time migration from Chromium `localStorage` (`writr-kanban-state`, `writr-note-status-by-path`, `writr-note-tag-by-path`, `writr-pinned-note-paths`) into `.writr/` JSON files.
  - Added `VaultWatcher` invalidating renderer note cache, file tree, Kanban state, and metadata on external edits.

- [x] **Milestone 3 — Phase Three Terminal Framework Evaluation & Prototype**
  - Audited `@opentui/react`/`@opentui/core@0.9.13`, `ink@8.0.0`, `ink@5.2.1`, and Bubble Tea against Node `v20.19.0`, Bun `1.3.13`, and React `18.2.0`.
  - Selected Ink v5 + React 18 (recorded in `docs/adr/0002-terminal-framework-selection.md`).

- [x] **Milestone 4 — CLI Implementation (`apps/terminal`)**
  - Implemented `writr` non-interactive CLI subcommands (`notes`, `boards`, `tasks`, `workspace`, `--json`, `--vault`, `--help`, `--version`) with predictable exit codes and stdin piping.

- [x] **Milestone 5 — Full-Screen Keyboard-First TUI (`apps/terminal`)**
  - Implemented full-screen TUI with alternate screen buffer & exit cleanup, resize responsiveness, Notes browser + Markdown viewer + `$EDITOR` handoff, Kanban board + card creation/editing/column moves, Workspaces view, Search view, fuzzy Command Palette, and configurable keybindings.

- [x] **Milestone 6 — Concurrency, Cross-App Compatibility & Distribution**
  - Added CLI integration tests, Ink TUI keyboard/editor tests, and cross-app Electron ↔ CLI/TUI compatibility tests.
  - Documented npm, Bun standalone binary, Homebrew, Linux, and Windows distribution in `docs/CLI-TUI.md` and `docs/adr/0003-distribution-and-packaging.md`.

- [x] **Milestone 7 — CLI-first hardening**
  - Commander-based CLI with the full command surface (move/copy/mkdir/pin/canvas, board columns, `ai`, `config`, `completion`), soft delete, `--yes` policy, and safe concurrent board/metadata writes.
  - Single-file bundle with no desktop dependencies, checksum-verified installers, and native-runner smoke tests. See ADR-0004 to ADR-0006.
  - Deferred: Kanban write-model unification in the desktop renderer, typed IPC contract table, TUI toolchain upgrade.
