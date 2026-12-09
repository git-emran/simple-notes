# ADR-0003: Terminal Distribution & Packaging Strategy

- **Date:** 2026-12-04
- **Status:** Accepted

## Context

The terminal CLI/TUI (`apps/terminal`, package `@writr/terminal`, binary `writr`) must be independently installable without requiring the Electron runtime.

## Decision

Support dual distribution paths from the same ESM TypeScript source in `apps/terminal`:
1. **Standard npm Distribution (`@writr/terminal`):** Compiled via `tsc` to `apps/terminal/dist/` with Node `>= 18` entrypoint (`#!/usr/bin/env node`), compatible with `npm install -g`, `npx`, and Homebrew Node formulas.
2. **Zero-Runtime Standalone Executable (`bun build --compile`):** Bundles `@writr/core`, `ink`, `react`, and Yoga into a single native binary per OS/architecture (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `windows-x64`) for users without Node.js or Bun installed, and suitable for standalone Homebrew / GitHub Releases / curl installers.

## Consequences

- Zero Electron dependencies appear in `apps/terminal/package.json` or `packages/core/package.json`.
- Both Node.js LTS (`>= 18`) and Bun (`>= 1.3`) are first-class execution targets.
