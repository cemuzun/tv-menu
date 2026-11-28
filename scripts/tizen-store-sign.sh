#!/usr/bin/env bash
# Sign dist-pkg/Vitrin.wgt with the author certificate only.
# Samsung adds its distributor signature when the package is published
# from Seller Office. This script does not create a certificate.
#
#   TIZEN_AUTHOR_P12_BASE64
#   TIZEN_AUTHOR_PASSWORD
set -euo pipefail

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
if [[ ! -f "$ROOT/dist-pkg/Vitrin.wgt" ]]; then
  bash "$ROOT/scripts/build-wgt.sh"
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
printf '%s' "$TIZEN_AUTHOR_P12_BASE64" | base64 -d > "$WORK/author.p12"
unzip -q "$ROOT/dist-pkg/Vitrin.wgt" -d "$WORK/stage"
tizen security-profiles add \
  -- "$WORK/stage" \
  --name vitrin-store \
  --author "$WORK/author.p12" \
  --password "$TIZEN_AUTHOR_PASSWORD" \
  --force >/dev/null
(
  cd "$WORK/stage"
  tizen package -t wgt -s vitrin-store -- .
)
SIGNED="$(find "$WORK/stage" -maxdepth 1 -name '*.wgt' -print -quit)"
if [[ -z "$SIGNED" ]]; then
  echo "tizen package did not write a store widget. The author certificate must come from Samsung Certificate Manager." >&2
  exit 1
fi
cp "$SIGNED" "$ROOT/dist-pkg/vitrin-store.wgt"
echo "Wrote $ROOT/dist-pkg/vitrin-store.wgt"
