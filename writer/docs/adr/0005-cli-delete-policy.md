# ADR-0005: CLI Delete Policy

- **Date:** 2026-12-13
- **Status:** Accepted

## Context
The CLI hard-deleted while the desktop app moves items to the OS trash.

## Decision
The CLI soft-deletes into `<vault>/.writr/trash/<timestamp>-<name>` through the core's injectable `trashHandler` (no core change). `--permanent` deletes irreversibly. Both prompt in a TTY and require `--yes` otherwise. Paths are checked against the vault root (exit 5).

## Consequences
Trash is not emptied automatically. The desktop keeps the OS trash; the two policies differ by adapter by design.
