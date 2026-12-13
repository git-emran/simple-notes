# ADR-0006: CLI Distribution

- **Date:** 2026-12-13
- **Status:** Accepted (refines ADR-0003)

## Decision
- One esbuild bundle `dist/writr.mjs` contains `@writr/core`, Ink and Commander; the npm package has no runtime dependencies and `@writr/core` stays private.
- The primary channel is Bun `--compile` binaries built and smoke-tested on native runners, published with `SHA256SUMS` and checksum-verifying install scripts. A CI check fails if the bundle or tarball contains Electron, node-pty, CodeMirror, xterm, Univer, Excalidraw or react-dom.
- The CLI is built from a filtered workspace install and never installs Electron.
- No auto-updater. No npm registry publish until a package name is chosen (bare `writr` is taken).

## Consequences
Binaries are about 118 MB (Windows, measured). The darwin binaries are unsigned. darwin-x64 is cross-compiled and not executed in CI; linux-arm64 is optional.
