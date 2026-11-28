#!/usr/bin/env bash
# Sign the packaged Vitrin widget with a Samsung TV certificate profile and
# install it on a TV that is already in Developer Mode.
#
#   scripts/tizen-sign-install.sh --profile VitrinTV --ip 192.168.1.40
#   scripts/tizen-sign-install.sh --profile VitrinTV --ip 192.168.1.40 --port 26101
#
# Requires Tizen Studio's `tizen` and `sdb` on PATH. The profile name is the
# one shown in Certificate Manager, not a file path.
set -euo pipefail

PROFILE=""
IP=""
PORT="26101"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --profile)
      PROFILE="${2:-}"
      shift 2
      ;;
    --ip)
      IP="${2:-}"
      shift 2
      ;;
    --port)
      PORT="${2:-}"
      shift 2
      ;;
    -h|--help)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -z "$PROFILE" || -z "$IP" ]]; then
  echo "Usage: scripts/tizen-sign-install.sh --profile <CertificateProfile> --ip <TV-IP>" >&2
  exit 1
fi
if ! command -v tizen >/dev/null 2>&1 || ! command -v sdb >/dev/null 2>&1; then
  echo "tizen and sdb must be on PATH. Install Tizen Studio and the TV extension, then open a new shell." >&2
  exit 1
fi

bash "$ROOT/scripts/build-wgt.sh" >/dev/null
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
unzip -q "$ROOT/dist-pkg/Vitrin.wgt" -d "$STAGE"
(
  cd "$STAGE"
  tizen package -t wgt -s "$PROFILE" -- .
)
SIGNED="$(find "$STAGE" -maxdepth 1 -name '*.wgt' -print -quit)"
if [[ -z "$SIGNED" ]]; then
  echo "tizen package did not produce a .wgt. Check that the certificate profile name is exact." >&2
  exit 1
fi
cp "$SIGNED" "$ROOT/dist-pkg/vitrin.wgt"

echo "Connecting to $IP"
sdb connect "$IP"
TARGET="$IP:$PORT"
if ! sdb devices | grep -q "$IP"; then
  echo "The TV did not appear in sdb devices. Developer Mode must list this computer's IP, then the TV needs a reboot." >&2
  exit 1
fi
tizen install -n "$ROOT/dist-pkg/Vitrin-signed.wgt" -t "$TARGET"
echo "Installed Vitrin on $TARGET. Open it from the TV app list. The browser is not the Samsung app."
