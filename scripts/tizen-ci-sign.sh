#!/usr/bin/env bash
# Sign dist-pkg/Vitrin.wgt with the Samsung author and distributor certificates
# supplied as base64 environment variables. Prints no passwords.
#
#   TIZEN_AUTHOR_P12_BASE64
#   TIZEN_AUTHOR_PASSWORD
#   TIZEN_DISTRIBUTOR_P12_BASE64
#   TIZEN_DISTRIBUTOR_PASSWORD
#
# `tizen` must already be on PATH. The distributor certificate is issued by
# Samsung and only installs on the TVs whose DUIDs were listed when it was created.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
for name in TIZEN_AUTHOR_P12_BASE64 TIZEN_AUTHOR_PASSWORD TIZEN_DISTRIBUTOR_P12_BASE64 TIZEN_DISTRIBUTOR_PASSWORD; do
  if [[ -z "${!name:-}" ]]; then
    echo "Missing $name. The signed package is not produced." >&2
    exit 1
  fi
done
if ! command -v tizen >/dev/null 2>&1; then
  echo "tizen is not on PATH." >&2
  exit 1
fi
if [[ ! -f "$ROOT/dist-pkg/Vitrin.wgt" ]]; then
  bash "$ROOT/scripts/build-wgt.sh"
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
printf '%s' "$TIZEN_AUTHOR_P12_BASE64" | base64 -d > "$WORK/author.p12"
printf '%s' "$TIZEN_DISTRIBUTOR_P12_BASE64" | base64 -d > "$WORK/distributor.p12"
unzip -q "$ROOT/dist-pkg/Vitrin.wgt" -d "$WORK/stage"

# profiles.xml lives next to the package. Passwords stay in the environment.
tizen security-profiles add \
  -- "$WORK/stage" \
  --name vitrin \
  --author "$WORK/author.p12" \
  --password "$TIZEN_AUTHOR_PASSWORD" \
  --dist "$WORK/distributor.p12" \
  --dist-password "$TIZEN_DISTRIBUTOR_PASSWORD" \
  --force >/dev/null

(
  cd "$WORK/stage"
  tizen package -t wgt -s vitrin -- .
)
SIGNED="$(find "$WORK/stage" -maxdepth 1 -name '*.wgt' -print -quit)"
if [[ -z "$SIGNED" ]]; then
  echo "tizen package did not write a widget." >&2
  exit 1
fi
cp "$SIGNED" "$ROOT/dist-pkg/vitrin.wgt"
echo "Wrote $ROOT/dist-pkg/vitrin.wgt"
