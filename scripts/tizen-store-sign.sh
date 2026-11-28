#!/usr/bin/env bash
# Sign dist-pkg/Vitrin.wgt for Seller Office.
#
# The Tizen CLI stores profile passwords in the OS keyring. A headless job has
# no Secret Service, so `tizen package` fails with "Invalid password" and must
# not be allowed to publish an unsigned widget. This script opens a throwaway
# keyring for one run, signs with the Samsung author certificate plus the SDK's
# current public distributor certificate, and checks that both signature files
# are inside the package.
#
# Required environment, never printed:
#   TIZEN_AUTHOR_P12_BASE64
#   TIZEN_AUTHOR_PASSWORD
#
# The author certificate comes from Samsung Certificate Manager. Keep that same
# file for every future store update. The distributor file used here is the
# SDK public signer (the previous default expired in 2022). Samsung replaces
# it with the store distributor certificate at publish.
set -euo pipefail

if [[ "${VITRIN_TIZEN_KEYRING:-}" != 1 ]]; then
  export VITRIN_TIZEN_KEYRING=1
  exec dbus-run-session -- "$0" "$@"
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
for name in TIZEN_AUTHOR_P12_BASE64 TIZEN_AUTHOR_PASSWORD; do
  if [[ -z "${!name:-}" ]]; then
    echo "Missing $name. Create the author certificate in Samsung Certificate Manager and store it as a GitHub secret." >&2
    exit 1
  fi
done
if ! command -v tizen >/dev/null 2>&1; then
  echo "tizen is not on PATH." >&2
  exit 1
fi
if ! command -v gnome-keyring-daemon >/dev/null 2>&1; then
  echo "gnome-keyring-daemon is not installed." >&2
  exit 1
fi
if [[ ! -f "$ROOT/dist-pkg/Vitrin.wgt" ]]; then
  bash "$ROOT/scripts/build-wgt.sh"
fi

SDK="${TIZEN_STUDIO:-$HOME/tizen-studio}"
DIST="$SDK/tools/certificate-generator/certificates/distributor/sdk-public/tizen-distributor-signer-new.p12"
if [[ ! -f "$DIST" ]]; then
  echo "SDK public distributor certificate was not found under certificate-generator." >&2
  find "$SDK/tools/certificate-generator/certificates/distributor" -name '*.p12' -print >&2 || true
  exit 1
fi

WORK="$(mktemp -d)"
PROFILE_DIR="${HOME}/.tizen-studio-data/profile"
cleanup() {
  rm -rf "$WORK"
  rm -f "$PROFILE_DIR/profiles.xml"
}
trap cleanup EXIT

export XDG_DATA_HOME="$WORK/xdg"
mkdir -p "$XDG_DATA_HOME"
if [[ -z "${XDG_RUNTIME_DIR:-}" ]]; then
  export XDG_RUNTIME_DIR="$WORK/runtime"
  mkdir -p "$XDG_RUNTIME_DIR"
  chmod 700 "$XDG_RUNTIME_DIR"
fi
keyring_out="$WORK/keyring.out"
keyring_err="$WORK/keyring.err"
set +e
printf '' | gnome-keyring-daemon --start --unlock --components=secrets >"$keyring_out" 2>"$keyring_err"
keyring_status=$?
set -e
echo "gnome-keyring-daemon exit ${keyring_status}"
if [[ -s "$keyring_out" ]]; then
  cat "$keyring_out"
fi
if [[ -s "$keyring_err" ]]; then
  cat "$keyring_err" >&2
fi
if [[ "$keyring_status" -ne 0 ]]; then
  exit "$keyring_status"
fi
# shellcheck disable=SC2046
eval "$(cat "$keyring_out")"
export GNOME_KEYRING_CONTROL SSH_AUTH_SOCK
if [[ -z "${GNOME_KEYRING_CONTROL:-}" ]]; then
  echo "Throwaway keyring did not start." >&2
  exit 1
fi
echo "Throwaway keyring is running."

printf '%s' "$TIZEN_AUTHOR_P12_BASE64" | base64 -d > "$WORK/author.p12"
mkdir -p "$PROFILE_DIR"
cat > "$PROFILE_DIR/profiles.xml" << 'EOF'
<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<profiles active="" version="3.1">
</profiles>
EOF

show_cli_log() {
  python3 - << 'PY'
import os
from pathlib import Path
password = os.environ.get("TIZEN_AUTHOR_PASSWORD", "")
candidates = [
    Path("tizen-studio-data/cli/logs/cli.log"),
    Path.home() / "tizen-studio-data/cli/logs/cli.log",
]
for path in candidates:
    if not path.is_file():
        continue
    text = path.read_text(errors="replace")
    if password:
        text = text.replace(password, "[redacted]")
    print(f"--- {path} ---")
    print(text[-5000:])
PY
}

# Flags match Tizen CLI 6.1: -n name, -a author p12, -p author password,
# -d distributor p12, -dp distributor password.
if ! tizen security-profiles add \
  -n vitrin-store \
  -a "$WORK/author.p12" \
  -p "$TIZEN_AUTHOR_PASSWORD" \
  -d "$DIST" \
  -dp tizenpkcs12passfordsigner; then
  echo "security-profiles add failed." >&2
  show_cli_log >&2
  exit 1
fi

unzip -q "$ROOT/dist-pkg/Vitrin.wgt" -d "$WORK/stage"
if ! (
  cd "$WORK/stage"
  tizen package -t wgt -s vitrin-store -- .
); then
  echo "tizen package failed." >&2
  show_cli_log >&2
  exit 1
fi
SIGNED="$(find "$WORK/stage" -maxdepth 1 -name '*.wgt' -print -quit)"
if [[ -z "$SIGNED" ]]; then
  echo "tizen package did not write a widget." >&2
  exit 1
fi
NAMES="$(unzip -Z1 "$SIGNED")"
if ! grep -qx 'author-signature.xml' <<< "$NAMES" || ! grep -qx 'signature1.xml' <<< "$NAMES"; then
  echo "The widget is not signed. Refusing to publish it." >&2
  echo "$NAMES" >&2
  exit 1
fi
cp "$SIGNED" "$ROOT/dist-pkg/vitrin-store.wgt"
echo "Wrote $ROOT/dist-pkg/vitrin-store.wgt with author-signature.xml and signature1.xml"
