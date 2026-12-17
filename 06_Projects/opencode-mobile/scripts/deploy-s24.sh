#!/usr/bin/env bash
# Deploy the built rls-mobile APK to the S24.
#
# Two install paths, tried in this order:
#
#   1. ADB over the phone's Wireless debugging port — fully silent
#      (`adb install -r`), no tap on the phone. Needs the one-time pairing
#      done beforehand (see "One-time setup" below).
#   2. Termux:API `termux-open`, which opens the package installer and needs
#      one Install tap. Used only when the ADB path is unavailable or `--tap`
#      is passed.
#
# The phone must be reachable as `s24` (10.66.0.5:8022). If sshd is down, start
# it in Termux:  sshd
#
# Usage:
#   scripts/deploy-s24.sh [path/to/app-release.apk]
#   scripts/deploy-s24.sh --verify
#   scripts/deploy-s24.sh --tap        # force the installer-tap path
#
# One-time setup (human, ~30 s, because Android refuses an ADB install from an
# unauthorized computer):
#   1. Settings → Developer options → Wireless debugging → on.
#   2. "Pair device with pairing code"; then from Termux on the phone:
#        adb pair localhost:<pair-port> <six-digit-code>
#      or from this host:
#        adb pair <phone-ip>:<pair-port> <six-digit-code>
#   3. Nothing else: this script resolves the connect port itself
#      (`service.adb.tls.port`, a cached port, then a scan of the ephemeral
#      range) and installs silently from then on.
#
# Wireless debugging can drop at reboot; rerunning then re-discovers the port,
# and no new tap is needed while the pairing key stays on the phone.
set -euo pipefail

HOST="${S24_HOST:-s24}"
HOST_IP="${S24_IP:-10.66.0.5}"
PKG="${S24_PACKAGE:-com.reallifespark.opencode}"
REMOTE_APK="${S24_APK_PATH:-/sdcard/Download/rls-mobile.apk}"
WAIT_SECS="${S24_WAIT_SECS:-300}"
PORT_CACHE="${S24_PORT_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/rls-s24-adb-port}"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APK="$here/android/app/build/outputs/apk/release/app-release.apk"
MODE=auto
endpoint=""

case "${1:-}" in
  --verify) MODE=verify ;;
  --tap) MODE=tap ;;
  "") ;;
  *) APK="$1" ;;
esac

ssh_ok() {
  ssh -o BatchMode=yes -o ConnectTimeout=4 "$HOST" true 2>/dev/null
}

wait_for_ssh() {
  local deadline=$((SECONDS + WAIT_SECS))
  echo "waiting for $HOST sshd (up to ${WAIT_SECS}s)..." >&2
  until ssh_ok; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "ERROR: $HOST is not reachable on ssh. In Termux run: sshd" >&2
      exit 2
    fi
    sleep 3
  done
}

adb_ready() {
  command -v adb >/dev/null 2>&1 || return 1
  adb start-server >/dev/null 2>&1 || return 1
}

# The wireless-debugging connect port is re-picked whenever the toggle flips.
# scripts/adb-phone.sh owns discovery (already-connected device, cached port,
# `service.adb.tls.port` over Termux ssh, mDNS, then an nmap scan) and keeps the
# same cache file, so the install loop and manual adb use share one endpoint.
discover_endpoint() {
  local found
  found="$(ADB_PHONE_HOSTS="$HOST_IP" \
    ADB_PHONE_SSH="$HOST" \
    ADB_PHONE_ENDPOINT="${S24_ADB_ENDPOINT:-}" \
    ADB_PHONE_PORT_CACHE="$PORT_CACHE" \
    "$here/scripts/adb-phone.sh")" || return 1
  endpoint="$found"
  return 0
}

install_adb() {
  local out
  if ! discover_endpoint; then
    echo "no wireless-debugging endpoint found" >&2
    return 1
  fi
  echo "installing over adb at $endpoint (no phone tap) ..." >&2
  if ! out="$(adb -s "$endpoint" install -r -d "$APK" 2>&1)"; then
    echo "$out" >&2
    return 1
  fi
  echo "$out" >&2
  adb -s "$endpoint" shell dumpsys package "$PKG" 2>/dev/null \
    | grep -E 'versionName|lastUpdateTime|codePath' | head -4 >&2 || true
  return 0
}

install_tap() {
  local sha_local sha_remote
  echo "copying to $HOST:$REMOTE_APK ..." >&2
  scp -q "$APK" "$HOST:$REMOTE_APK"
  sha_local="$(sha256sum "$APK" | awk '{print $1}')"
  sha_remote="$(ssh "$HOST" "sha256sum '$REMOTE_APK'" | awk '{print $1}')"
  if [ "$sha_local" != "$sha_remote" ]; then
    echo "ERROR: sha256 mismatch after copy (local $sha_local, remote $sha_remote)" >&2
    return 3
  fi
  echo "hash verified on the phone" >&2
  echo "opening the package installer on the phone ..." >&2
  if ! ssh "$HOST" "termux-open --content-type application/vnd.android.package-archive '$REMOTE_APK'"; then
    ssh "$HOST" "am start -a android.intent.action.VIEW -d 'file://$REMOTE_APK' -t application/vnd.android.package-archive"
  fi
  echo "Install the update on the phone, then run: $0 --verify" >&2
}

verify_installed() {
  wait_for_ssh
  if adb_ready && discover_endpoint; then
    echo "installed package (adb):" >&2
    adb -s "$endpoint" shell dumpsys package "$PKG" 2>/dev/null \
      | grep -E 'versionName|lastUpdateTime|codePath' | head -4 >&2 || true
    adb -s "$endpoint" shell pm list packages "$PKG" >&2 || true
    return 0
  fi
  echo "installed package (termux, limited):" >&2
  ssh "$HOST" "pm list packages | grep -F '$PKG'" || true
  ssh "$HOST" "dumpsys package '$PKG' 2>/dev/null | grep -E 'versionName|lastUpdateTime' | head -3" || true
}

if [ "$MODE" = verify ]; then
  verify_installed
  exit 0
fi

if [ ! -f "$APK" ]; then
  echo "ERROR: APK not found: $APK" >&2
  exit 1
fi

echo "APK: $APK"
echo "     $(stat -c%s "$APK") bytes, sha256 $(sha256sum "$APK" | awk '{print $1}')"

wait_for_ssh

if [ "$MODE" = auto ] && adb_ready && install_adb; then
  echo "installed silently over adb; no tap needed" >&2
  exit 0
fi

install_tap
