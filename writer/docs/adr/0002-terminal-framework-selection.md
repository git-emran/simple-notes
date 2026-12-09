# ADR-0002: Terminal Framework Selection (Ink v5 + React 18)

- **Date:** 2026-12-04
- **Status:** Accepted

## Context

Phase Three required evaluating OpenTUI (`@opentui/react` + `@opentui/core`), Ink (`ink`), and Bubble Tea (Go as architectural comparison) against runtime compatibility, native dependency requirements, React version compatibility, packaging/distribution, keyboard/resize ergonomics, and code sharing with `@writr/core`.

### Empirical Findings (`npm view` & local runtime checks on macOS arm64)

1. **OpenTUI (`@opentui/core@0.9.13`, `@opentui/react@0.9.13`)**:
   - Declares `engines: { bun: ">=1.3.14", node: ">=26.4.0" }` (`--experimental-ffi` on Node).
   - Local environment (`Node v20.19.0`, `Bun 1.3.13`) cannot run `@opentui/core` out-of-the-box without upgrading Node to >=26.4.0 or Bun to >=1.3.14.
   - Requires `react >= 19.2.0` (`jsxImportSource: "@opentui/react"`), conflicting with the Electron app's hoisted `react@18.2.0` unless duplicated.
   - Ships 8 platform-specific native Zig FFI packages (`@opentui/core-{darwin,linux,win32}-{x64,arm64}` + `-musl`), complicating plain `npm install -g writr` distribution for Node 20/22 LTS users.
2. **Ink v8 (`ink@8.0.0`)**:
   - Declares `engines: { node: ">=22" }` and `peerDependencies: { react: ">=19.3.0" }`, also incompatible with Node 20.x and React 18.
3. **Ink v5 (`ink@5.2.1`)**:
   - Declares `engines: { node: ">=18" }` and `peerDependencies: { react: ">=18.0.0" }`, matching this repository's `react@18.2.0` and running natively on both **Node v20.19.0** and **Bun 1.3.13**.
   - Zero OS-specific native binary addons (uses `yoga-layout ~3.2.1`), enabling clean `npm` / `npx` / Homebrew / Linux / Windows / Bun standalone distribution with zero dependency on Electron.
4. **Bubble Tea (Go)**:
   - Strong architecture reference (Elm Architecture Model-Update-View, declarative keymaps, clean command/message loop), which we adopt structurally in TypeScript/React, but rejected as implementation language to avoid rewriting `@writr/core` in Go or adding cross-language RPC/build complexity.

## Decision

Adopt **Ink v5 (`ink@^5.2.1`) with React 18** inside `apps/terminal`, structured cleanly with an Elm-inspired view/keymap architecture (`keybindings.ts`, alternate screen buffer management, `useTerminalSize` resize hook, and `$EDITOR` suspend/restore handoff).

## Consequences

- **Positive:** Immediate compatibility with Node 18/20/22+, Bun, npm/npx distribution, macOS/Linux/Windows, and shared React 18 workspace dependencies without native Zig FFI toolchain lock-in.
- **Reversibility:** All business logic lives in `@writr/core`; if OpenTUI matures for LTS Node runtimes in the future, only `apps/terminal/src/tui/*` presentation components would need adaptation.
