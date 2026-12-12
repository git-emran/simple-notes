# ADR-0004: CLI Stack and Node >= 22

- **Date:** 2026-12-13
- **Status:** Accepted (supersedes the Node >= 18 premise of ADR-0002 and ADR-0003)

## Context
The hand-rolled argv parser silently mishandled new boolean flags, and a 778-line switch held every command. Node 20 reached end of life in April 2026.

## Decision
- Commander 15 with `@commander-js/extra-typings`, one module per resource under `src/cli/commands/`. `runCli(argv, runtime)` keeps its signature; I/O is injectable.
- Node >= 22 for the npm path and CI. The TUI stays on Ink 5 / React 18 (Ink 8 needs React 19.3; no verified problem justifies the move).
- Exit codes and the `{error, code}` JSON error shape are unchanged.

## Consequences
Users on Node < 22 must use the standalone binary. Revisit the TUI stack when Ink or OpenTUI changes materially.
