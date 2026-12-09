# ADR-0001: Shared Core Package & File-Based Persistence Strategy

- **Date:** 2026-12-03
- **Status:** Accepted

## Context

The audit of the Writer codebase showed:
1. Notes and `.canvas` files are stored as plain files in the active vault directory (`~/Writr` or custom vault path in `vault-config.json`), managed by Node `fs-extra` in the Electron main process.
2. Kanban boards (`writr-kanban-state`), note statuses (`writr-note-status-by-path`), note tags (`writr-note-tag-by-path`), and pins (`writr-pinned-note-paths`) were persisted solely in Electron's Chromium `localStorage` via Jotai `atomWithStorage`.
3. No SQLite database or test runner (`test.js` was missing) existed in the repository.

Sharing Chromium LevelDB `localStorage` concurrently between Electron and an independent CLI/TUI process is unsafe and unreliable. At the same time, introducing SQLite would duplicate sources of truth or require migrating plain-Markdown vaults unnecessarily.

## Decision

1. **Create `packages/core` (`@writr/core`)** with zero dependencies on Electron, React, or terminal UI libraries, separated into:
   - Pure browser-safe `domain/*` exports (usable by Electron renderer, main, CLI, and TUI).
   - Node/Bun `repositories/*`, `services/*`, and `events/*` exports (using built-in `node:fs/promises`, `node:path`, `node:crypto`, `node:events` with zero third-party dependencies).
2. **Persist shared Kanban and Note Metadata as atomic JSON files inside `<vault>/.writr/`**:
   - `<vault>/.writr/kanban.json`
   - `<vault>/.writr/metadata.json` (keyed by normalized vault-relative paths)
   - `<configDir>/vault-config.json` (compatible with `{ customVaultPath }`, extended optionally with `{ workspaces, activeWorkspaceId }`)
3. **Preserve 100% backward compatibility**:
   - `.writr/` starts with `.` so existing file tree scanning (`dirent.name.startsWith('.')`) naturally hides it from the note tree.
   - Electron performs an automatic one-time migration from `localStorage` into `<vault>/.writr/` when those files do not yet exist.
   - All file writes use temp-file + atomic rename with optional `expectedMtimeMs` conflict detection, paired with a debounced vault watcher to invalidate Electron caches when CLI/TUI modifies files.

## Consequences

- **Positive:** Plain files + JSON remain human-inspectable, git-friendly, portable across machines, and concurrently accessible by Electron, CLI, and TUI without native database driver headaches.
- **Negative / Mitigations:** Concurrent writes from two processes could race without safeguards; mitigated via atomic rename writes, optimistic concurrency checks (`expectedMtimeMs`), and file watchers.
