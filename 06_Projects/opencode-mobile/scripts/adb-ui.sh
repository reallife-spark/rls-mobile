#!/usr/bin/env bash
# Device UI helper for the S24 (wraps adb with the things that bit us).
#
# Usage:
#   scripts/adb-ui.sh dump                     dump the view hierarchy (stdout)
#   scripts/adb-ui.sh find "Text"              print "x y" centre of the first node containing Text
#   scripts/adb-ui.sh tap "Text"               tap the centre of that node
#   scripts/adb-ui.sh tapxy X Y                tap absolute device coordinates
#   scripts/adb-ui.sh type "some text"         type text into the focused field
#   scripts/adb-ui.sh key BACK                 send a keyevent (KEYCODE_ prefix optional)
#   scripts/adb-ui.sh open rlspark://settings  open a deep link in the app
#   scripts/adb-ui.sh wait "Text" [timeout]    poll until Text appears (default 20 s)
#   scripts/adb-ui.sh shot [path]              save a PNG screenshot (default /tmp/opencode/s24.png)
#   scripts/adb-ui.sh whitelist                add the app to the Doze whitelist
#
# Notes:
#   - Bounds come from uiautomator (device px, 1440x3120). Never estimate tap
#     coordinates from a viewed screenshot - previews are downscaled (~922x2000).
#   - uiautomator sometimes fails with "could not get idle state" while the
#     cockpit telemetry animates; dump retries before giving up.
#   - The phone may be in use; snapshot before each tap, prefer `open` deep links
#     over tapping tabs.
set -euo pipefail

APP_ID="com.reallifespark.opencode"
cd "$(dirname "$0")/.."

serial() {
  if [[ -n "${ADB_PHONE_ENDPOINT:-}" ]]; then printf '%s' "$ADB_PHONE_ENDPOINT"; return; fi
  if [[ -n "${ANDROID_SERIAL:-}" ]]; then printf '%s' "$ANDROID_SERIAL"; return; fi
  local s
  s="$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device"{print $1; exit}')"
  if [[ -z "$s" ]]; then s="$(scripts/adb-phone.sh --print 2>/dev/null || true)"; fi
  [[ -n "$s" ]] || { echo "no ADB device; run scripts/adb-phone.sh" >&2; exit 2; }
  printf '%s' "$s"
}

ui_dump() {
  local s="$1" tmp="/sdcard/rls-ui.xml" i
  for i in 1 2 3 4 5; do
    if adb -s "$s" shell uiautomator dump "$tmp" >/dev/null 2>&1 && adb -s "$s" shell test -s "$tmp" 2>/dev/null; then
      adb -s "$s" exec-out cat "$tmp" 2>/dev/null && return 0
    fi
    sleep 0.7
  done
  echo "uiautomator dump failed after 5 tries (animation?) — try again or use shot" >&2
  return 1
}

find_xy() {
  # stdin: uiautomator XML; $1: substring of text or content-desc
  python3 -c '
import sys, re, xml.etree.ElementTree as ET
want = sys.argv[1]
data = sys.stdin.read()
try:
    root = ET.fromstring(data)
except Exception as e:
    sys.exit(f"bad xml: {e}")
best = None
for n in root.iter("node"):
    a = n.attrib
    hay = [a.get("text", ""), a.get("content-desc", "")]
    if not any(want in h for h in hay):
        continue
    m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", a.get("bounds", ""))
    if not m:
        continue
    x1, y1, x2, y2 = map(int, m.groups())
    exact = want in hay
    cand = (0 if exact else 1, x1, y1, (x1 + x2) // 2, (y1 + y2) // 2)
    if best is None or cand < best:
        best = cand
if best is None:
    sys.exit(1)
print(best[3], best[4])
' "${1:?text}"
}

cmd="${1:-}"; shift || true
case "$cmd" in
  dump) ui_dump "$(serial)" ;;
  find) ui_dump "$(serial)" | find_xy "${1:?text}" ;;
  tap)
    text="${1:?text}"
    xy="$(ui_dump "$(serial)" | find_xy "$text")" || { echo "not found: $text" >&2; exit 1; }
    adb -s "$(serial)" shell input tap $xy ;;
  tapxy) adb -s "$(serial)" shell input tap "${1:?x}" "${2:?y}" ;;
  type) adb -s "$(serial)" shell input text "$(printf '%s' "${1:?text}" | sed 's/ /%s/g')" ;;
  key)
    k="${1:?key}"; k="${k#KEYCODE_}"
    adb -s "$(serial)" shell input keyevent "KEYCODE_$k" ;;
  open) adb -s "$(serial)" shell am start -a android.intent.action.VIEW -d "${1:?url}" -p "$APP_ID" >/dev/null ;;
  wait)
    text="${1:?text}"; timeout="${2:-20}"; end=$((SECONDS + timeout))
    while (( SECONDS < end )); do
      if ui_dump "$(serial)" 2>/dev/null | find_xy "$text" >/dev/null 2>&1; then
        echo "found: $text"; exit 0
      fi
      sleep 1
    done
    echo "timeout waiting for: $text" >&2; exit 1 ;;
  shot)
    out="${1:-/tmp/opencode/s24.png}"; mkdir -p "$(dirname "$out")"
    adb -s "$(serial)" exec-out screencap -p > "$out"; echo "$out" ;;
  whitelist) adb -s "$(serial)" shell dumpsys deviceidle whitelist "+$APP_ID" ;;
  *) sed -n '2,22p' "$0"; exit 2 ;;
esac
