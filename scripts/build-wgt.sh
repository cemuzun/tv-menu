#!/usr/bin/env bash
# Packs an unsigned Samsung TV widget. Installable packages must be signed
# in Tizen Studio (Certificate Manager + `tizen package`). See the README.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAGE="$(mktemp -d)"
cp "$ROOT/tizen/config.xml" "$ROOT/tizen/index.html" "$ROOT/tizen/icon.png" "$STAGE/"
cp "$ROOT/player/player.css" "$ROOT/player/player.js" "$ROOT/player/awake.js" "$STAGE/"
mkdir -p "$ROOT/dist-pkg"
rm -f "$ROOT/dist-pkg/Vitrin.wgt"
(
  cd "$STAGE"
  zip -qr "$ROOT/dist-pkg/Vitrin.wgt" .
)
rm -rf "$STAGE"
echo "Wrote $ROOT/dist-pkg/Vitrin.wgt (unsigned)"
