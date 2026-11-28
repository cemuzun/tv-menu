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
export WORK
# Tizen CLI 6.1 writes the profile here, not under ~/.tizen-studio-data.
PROFILE_FILE="${HOME}/tizen-studio-data/profile/profiles.xml"
cleanup() {
  rm -rf "$WORK"
  rm -f "$PROFILE_FILE" "${HOME}/.tizen-studio-data/profile/profiles.xml"
}
trap cleanup EXIT

export XDG_DATA_HOME="$WORK/xdg"
mkdir -p "$XDG_DATA_HOME"
export XDG_RUNTIME_DIR="$WORK/runtime"
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
# --start does not print environment variables on this gnome-keyring, and it
# cannot be combined with --unlock. The control socket is created under the
# runtime directory. Unlock that new keyring with an empty password.
gnome-keyring-daemon --start --components=secrets >/dev/null
export GNOME_KEYRING_CONTROL="$XDG_RUNTIME_DIR/keyring"
if [[ ! -S "$GNOME_KEYRING_CONTROL/control" ]]; then
  echo "Throwaway keyring did not create a control socket." >&2
  exit 1
fi
printf '' | gnome-keyring-daemon --unlock --components=secrets
echo "Throwaway keyring is running."

printf '%s' "$TIZEN_AUTHOR_P12_BASE64" | base64 -d > "$WORK/author.p12"
# Confirm the PKCS#12 files open before the CLI stores the passwords. A wrong
# GitHub secret and a keyring lookup failure both surface later as "Invaild password".
if ! openssl pkcs12 -in "$WORK/author.p12" -noout -passin env:TIZEN_AUTHOR_PASSWORD >/dev/null 2>"$WORK/openssl-author.err"; then
  echo "TIZEN_AUTHOR_PASSWORD does not open the author certificate." >&2
  python3 - << 'PY'
import os
from pathlib import Path
password = os.environ.get("TIZEN_AUTHOR_PASSWORD", "")
text = Path(os.environ["WORK"], "openssl-author.err").read_text(errors="replace")
if password:
    text = text.replace(password, "[redacted]")
print(text.strip())
PY
  exit 1
fi
# The SDK distributor p12 uses RC2, which OpenSSL 3 only reads with -legacy.
if ! openssl pkcs12 -in "$DIST" -noout -legacy -passin pass:tizenpkcs12passfordsigner >/dev/null 2>"$WORK/openssl-dist.err"; then
  echo "The SDK public distributor certificate did not open with the published SDK password." >&2
  cat "$WORK/openssl-dist.err" >&2
  exit 1
fi
echo "Author and distributor certificates open."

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
# The CLI stores password *paths* and reads them back with secret-tool. On a
# headless runner that lookup returns nothing and `tizen package` reports
# "Invaild password". Write the passwords into the profile the CLI just saved.
python3 - << 'PY'
import os
import re
from pathlib import Path

path = Path.home() / "tizen-studio-data/profile/profiles.xml"
if not path.is_file():
    dotted = Path.home() / ".tizen-studio-data/profile/profiles.xml"
    path = dotted if dotted.is_file() else path
if not path.is_file():
    raise SystemExit("security-profiles add did not write profiles.xml")
author = os.environ["TIZEN_AUTHOR_PASSWORD"]
distributor = "tizenpkcs12passfordsigner"
text = path.read_text()
text = re.sub(r'(<profiles\b[^>]*\bactive=")[^"]*"', r'\1vitrin-store"', text, count=1)

def replace_item(tag: str) -> str:
    found = re.search(r'password="([^"]*)"', tag)
    if not found:
        return tag
    value = found.group(1)
    if not (value.endswith(".pwd") or value.startswith("/") or "keystore" in value):
        return tag
    which = re.search(r'distributor="(\d+)"', tag)
    secret = author if which and which.group(1) == "0" else distributor
    return tag[: found.start(1)] + secret + tag[found.end(1) :]

parts = re.split(r"(<profileitem\b[^>]*>)", text)
changed = 0
out = []
for part in parts:
    if part.startswith("<profileitem"):
        updated = replace_item(part)
        if updated != part:
            changed += 1
        out.append(updated)
    else:
        out.append(part)
if changed < 2:
    redacted = re.sub(r'password="[^"]*"', 'password="[redacted]"', text)
    print(redacted)
    raise SystemExit(f"Expected to inline 2 signing passwords, updated {changed}.")
path.write_text("".join(out))
Path(os.environ["WORK"], "profiles.path").write_text(str(path))
print(f"Inlined {changed} signing passwords.")
PY
PROFILES_PATH="$(cat "$WORK/profiles.path")"
tizen cli-config "profiles.path=$PROFILES_PATH"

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
