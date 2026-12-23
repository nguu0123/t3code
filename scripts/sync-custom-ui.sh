#!/usr/bin/env bash
set -euo pipefail

REPO="${T3_CUSTOM_UI_REPO:-nguu0123/t3code}"
DEST_DIR="${T3_CUSTOM_UI_DIR:-$HOME/t3code-nguu0123-custom}"
REQUESTED_VERSION=""
FORCE=0
CHECK_ONLY=0

usage() {
  cat <<'EOF'
Usage: sync-custom-ui.sh [options]

Downloads the prebuilt T3 Code custom frontend bundle matching your installed
T3 Code Desktop version and atomically updates your custom frontend folder.
T3 Code Desktop watches index.html and reloads automatically.

Options:
  --version <vX.Y.Z>   Override auto-detected T3 Code version (e.g. v0.1.17)
  --dir <path>         Target folder (default: ~/t3code-nguu0123-custom)
  --repo <owner/repo>  Fork repository (default: nguu0123/t3code)
  --force              Re-download even if the same build is already installed
  --check              Print detected version and remote status without modifying files
  -h, --help           Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --version)
      REQUESTED_VERSION="${2:-}"
      shift 2
      ;;
    --dir)
      DEST_DIR="${2:-}"
      shift 2
      ;;
    --repo)
      REPO="${2:-}"
      shift 2
      ;;
    --force)
      FORCE=1
      shift
      ;;
    --check)
      CHECK_ONLY=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

detect_installed_version() {
  if [[ -n "$REQUESTED_VERSION" ]]; then
    echo "$REQUESTED_VERSION"
    return 0
  fi

  local ver=""
  if [[ "$(uname -s)" == "Darwin" ]]; then
    for plist in \
      "/Applications/T3 Code.app/Contents/Info.plist" \
      "$HOME/Applications/T3 Code.app/Contents/Info.plist" \
      "/Applications/T3 Code (Nightly).app/Contents/Info.plist" \
      "$HOME/Applications/T3 Code (Nightly).app/Contents/Info.plist"; do
      if [[ -f "$plist" ]]; then
        ver="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist" 2>/dev/null || true)"
        if [[ -n "$ver" ]]; then
          echo "$ver"
          return 0
        fi
      fi
    done
  fi

  if [[ -f "$HOME/.t3/runtime/service-state.json" ]]; then
    ver="$(sed -nE 's/.*"activeVersion"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' "$HOME/.t3/runtime/service-state.json" | head -n 1)"
    if [[ -n "$ver" ]]; then
      echo "$ver"
      return 0
    fi
  fi

  if command -v t3 >/dev/null 2>&1; then
    ver="$(t3 --version 2>/dev/null | sed -nE 's/.*v?([0-9]+\.[0-9]+\.[0-9]+[^[:space:]]*).*/\1/p' | head -n 1)"
    if [[ -n "$ver" ]]; then
      echo "$ver"
      return 0
    fi
  fi

  return 1
}

normalize_tag() {
  local raw="$1"
  raw="${raw#v}"
  printf 'v%s\n' "$raw"
}

verify_sha256() {
  local sums_file="$1"
  local dir="$2"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$dir" && sha256sum -c "$sums_file")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "$dir" && shasum -a 256 -c "$sums_file")
  else
    echo "Warning: neither sha256sum nor shasum found; skipping checksum verification." >&2
  fi
}

RAW_VERSION="$(detect_installed_version || true)"
if [[ -z "$RAW_VERSION" ]]; then
  echo "Could not auto-detect installed T3 Code version. Pass --version vX.Y.Z explicitly." >&2
  exit 1
fi

TAG="$(normalize_tag "$RAW_VERSION")"
RELEASE_TAG="custom-ui-${TAG}"
ARCHIVE_NAME="t3code-web-dist-${TAG}.tar.gz"
MANIFEST_NAME="manifest.json"
SUMS_NAME="SHA256SUMS.txt"

echo "Detected T3 Code version: ${TAG} (release ${RELEASE_TAG} from ${REPO})"

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

download_asset() {
  local name="$1"
  local out="$2"
  local url="https://github.com/${REPO}/releases/download/${RELEASE_TAG}/${name}"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    gh release download "$RELEASE_TAG" --repo "$REPO" --pattern "$name" --output "$out" --clobber >/dev/null 2>&1 && return 0
  fi
  curl -fsSL "$url" -o "$out"
}

if ! download_asset "$MANIFEST_NAME" "$TMP_DIR/$MANIFEST_NAME"; then
  echo "No custom UI release found for ${TAG} (${RELEASE_TAG}) in ${REPO}." >&2
  echo "Check https://github.com/${REPO}/releases or trigger the Custom UI Release workflow for ${TAG}." >&2
  exit 1
fi

REMOTE_SHA="$(sed -nE 's/.*"commitSha"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' "$TMP_DIR/$MANIFEST_NAME" | head -n 1)"
LOCAL_MANIFEST="${DEST_DIR}/.custom-ui-manifest.json"
LOCAL_TAG=""
LOCAL_SHA=""
if [[ -f "$LOCAL_MANIFEST" ]]; then
  LOCAL_TAG="$(sed -nE 's/.*"upstreamTag"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' "$LOCAL_MANIFEST" | head -n 1)"
  LOCAL_SHA="$(sed -nE 's/.*"commitSha"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' "$LOCAL_MANIFEST" | head -n 1)"
fi

if [[ "$CHECK_ONLY" -eq 1 ]]; then
  echo "Installed: ${LOCAL_TAG:-none} (${LOCAL_SHA:-none})"
  echo "Available: ${TAG} (${REMOTE_SHA:-unknown})"
  exit 0
fi

if [[ "$FORCE" -eq 0 && "$LOCAL_TAG" == "$TAG" && -n "$REMOTE_SHA" && "$LOCAL_SHA" == "$REMOTE_SHA" && -f "${DEST_DIR}/index.html" ]]; then
  echo "Already up to date: ${TAG} (${LOCAL_SHA:0:8}) at ${DEST_DIR}"
  exit 0
fi

echo "Downloading ${ARCHIVE_NAME}..."
download_asset "$ARCHIVE_NAME" "$TMP_DIR/$ARCHIVE_NAME"
download_asset "$SUMS_NAME" "$TMP_DIR/$SUMS_NAME"
verify_sha256 "$TMP_DIR/$SUMS_NAME" "$TMP_DIR"

PARENT_DIR="$(dirname "$DEST_DIR")"
mkdir -p "$PARENT_DIR"
STAGE_DIR="$(mktemp -d "${PARENT_DIR}/.t3code-custom-ui-stage.XXXXXX")"
tar -xzf "$TMP_DIR/$ARCHIVE_NAME" -C "$STAGE_DIR"

if [[ ! -f "$STAGE_DIR/index.html" ]]; then
  echo "Archive did not contain index.html at root; aborting." >&2
  rm -rf "$STAGE_DIR"
  exit 1
fi

cp "$TMP_DIR/$MANIFEST_NAME" "$STAGE_DIR/.custom-ui-manifest.json"
touch "$STAGE_DIR/index.html"

BACKUP_DIR=""
if [[ -d "$DEST_DIR" ]]; then
  BACKUP_DIR="${PARENT_DIR}/.t3code-custom-ui-prev.$$"
  mv "$DEST_DIR" "$BACKUP_DIR"
fi

mv "$STAGE_DIR" "$DEST_DIR"
if [[ -n "$BACKUP_DIR" && -d "$BACKUP_DIR" ]]; then
  rm -rf "$BACKUP_DIR"
fi

echo "Updated ${DEST_DIR} to ${TAG} (${REMOTE_SHA:0:8})."
echo "If not configured yet, open T3 Code Desktop -> View -> Use Custom Frontend... -> ${DEST_DIR}"
