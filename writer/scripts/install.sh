#!/usr/bin/env sh
# Installs the standalone `writr` CLI/TUI binary (Linux and macOS). No Node.js or Electron required.
#
#   curl -fsSL https://github.com/<owner>/<repo>/releases/latest/download/install.sh | sh
#
# Environment:
#   WRITR_VERSION      release tag to install, e.g. v3.4.0 (default: latest)
#   WRITR_INSTALL_DIR  target directory (default: $HOME/.local/bin)
#   WRITR_REPO         GitHub "owner/repo" (baked in by the release workflow)
#   WRITR_BASE_URL     override the download base URL (mirrors, testing)
#   WRITR_TARGET       override the detected platform, e.g. linux-x64 (testing)
set -eu

REPO="${WRITR_REPO:-__WRITR_REPO__}"
VERSION="${WRITR_VERSION:-latest}"
INSTALL_DIR="${WRITR_INSTALL_DIR:-$HOME/.local/bin}"

fail() { printf 'writr install: %s\n' "$1" >&2; exit 1; }

if [ -z "${WRITR_BASE_URL:-}" ]; then
  case "$REPO" in __WRITR_REPO__|"") fail "set WRITR_REPO=owner/repo (this copy of the script was not stamped by a release)";; esac
  if [ "$VERSION" = "latest" ]; then
    BASE_URL="https://github.com/$REPO/releases/latest/download"
  else
    BASE_URL="https://github.com/$REPO/releases/download/$VERSION"
  fi
else
  BASE_URL="$WRITR_BASE_URL"
fi

if [ -n "${WRITR_TARGET:-}" ]; then
  TARGET="$WRITR_TARGET"
else
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) fail "unsupported OS '$(uname -s)'. On Windows use install.ps1." ;;
  esac
  case "$(uname -m)" in
    x86_64|amd64) arch=x64 ;;
    arm64|aarch64) arch=arm64 ;;
    *) fail "unsupported CPU architecture '$(uname -m)'" ;;
  esac
  TARGET="$os-$arch"
fi

ASSET="writr-$TARGET"
case "$TARGET" in windows-*) ASSET="$ASSET.exe" ;; esac

command -v curl >/dev/null 2>&1 || fail "curl is required"
if command -v sha256sum >/dev/null 2>&1; then
  sha256() { sha256sum "$1" | cut -d ' ' -f 1; }
elif command -v shasum >/dev/null 2>&1; then
  sha256() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
else
  fail "sha256sum or shasum is required to verify the download"
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM

printf 'Downloading %s (%s)...\n' "$ASSET" "$VERSION"
curl -fsSL "$BASE_URL/$ASSET" -o "$TMP/$ASSET" || fail "download failed: $BASE_URL/$ASSET"
curl -fsSL "$BASE_URL/SHA256SUMS" -o "$TMP/SHA256SUMS" || fail "download failed: $BASE_URL/SHA256SUMS"

expected="$(awk -v f="$ASSET" '{ name=$2; sub(/^\*/, "", name); if (name == f) print $1 }' "$TMP/SHA256SUMS")"
[ -n "$expected" ] || fail "no checksum listed for $ASSET in SHA256SUMS"
actual="$(sha256 "$TMP/$ASSET")"
[ "$expected" = "$actual" ] || fail "checksum mismatch for $ASSET (expected $expected, got $actual); refusing to install"

mkdir -p "$INSTALL_DIR"
DEST="$INSTALL_DIR/writr"
case "$TARGET" in windows-*) DEST="$DEST.exe" ;; esac
mv "$TMP/$ASSET" "$DEST"
chmod +x "$DEST"
# macOS marks downloaded files as quarantined; curl does not, but clear it defensively.
[ "$(uname -s)" = "Darwin" ] && xattr -d com.apple.quarantine "$DEST" 2>/dev/null || true

printf 'Installed writr to %s\n' "$DEST"
case ":$PATH:" in
  *":$INSTALL_DIR:"*) ;;
  *) printf 'Add it to your PATH:  export PATH="%s:$PATH"\n' "$INSTALL_DIR" ;;
esac
