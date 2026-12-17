#!/usr/bin/env bash
# Keep an ADB connection to the phone alive over WireGuard.
#
# The phone is the S24: 10.66.0.5 on the WireGuard hub (10.66.0.1) and
# 192.168.178.55 on the home LAN. Wireless debugging re-picks its TCP port
# whenever the toggle flips or the phone reboots, so the endpoint cannot be
# hardcoded. This script repairs the local adb server, resolves the current
# port, connects, and prints the endpoint so other loops (deploy-s24.sh) can
# reuse it.
#
# Usage:
#   scripts/adb-phone.sh                connect and print the endpoint
#   scripts/adb-phone.sh --print        endpoint only, for $( )
#   scripts/adb-phone.sh --status       what adb and each host currently see
#   scripts/adb-phone.sh --wait [secs]  retry until a device answers (default 120)
#   scripts/adb-phone.sh --watch [secs] reconnect whenever the link drops
#   scripts/adb-phone.sh --restart      restart the adb server, then connect
#   scripts/adb-phone.sh --install-service   run --watch as a user unit
#   scripts/adb-phone.sh --remove-service    stop and delete that unit
#   scripts/adb-phone.sh --print-service     print the unit, install nothing
#
# Exit codes: 0 connected, 2 no endpoint found, 3 pairing required,
#             4 adb not installed, 5 a device answers but is not usable.
#
# Environment:
#   ADB_PHONE_ENDPOINT   force ip:port (skips discovery)
#   ADB_PHONE_HOSTS      candidate hosts, default "10.66.0.5 192.168.178.55"
#   ADB_PHONE_SSH        ssh alias/address for `getprop` discovery (default s24;
#                        set to "" to disable)
#   ADB_PHONE_PORT_CACHE cache file for the last good port
#   ADB_PHONE_SCAN       "0" disables the nmap ephemeral scoop (default: on when
#                        nmap exists)
#   ADB_PHONE_SCAN_RANGE ports to scoop, default 30000-61000
#   ADB_PHONE_WATCH_SECS interval baked into the service unit, default 20
#   ADB_PHONE_TCP_PORT   fixed fallback port, default 5555
#
# Phone side: Settings -> Developer options -> Wireless debugging, paired once.
# `adb tcpip 5555` (over USB) also works but resets on reboot; wireless
# debugging is the durable path. If the endpoint is gone, run the pairing flow
# again: adb pair <host>:<pair-port> <code>.
#
# Keep it connected across port changes and VPN re-handshakes. The port is
# re-scooped whenever the cached one stops answering, and the watch loop runs as
# a user unit so adb is always attached:
#   scripts/adb-phone.sh --install-service
#   systemctl --user status rls-adb-phone.service
#   scripts/adb-phone.sh --remove-service
set -uo pipefail

HOSTS="${ADB_PHONE_HOSTS:-10.66.0.5 192.168.178.55}"
SSH_HOST="${ADB_PHONE_SSH-s24}"
PORT_CACHE="${ADB_PHONE_PORT_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/rls-phone-adb-port}"
TCP_PORT="${ADB_PHONE_TCP_PORT:-5555}"
SCAN="${ADB_PHONE_SCAN:-auto}"
SCAN_RANGE="${ADB_PHONE_SCAN_RANGE:-30000-61000}"
ADB_TIMEOUT="${ADB_PHONE_TIMEOUT:-10}"

MODE=connect
WAIT_SECS=120
WATCH_SECS=30

case "${1:-}" in
  --print) MODE=print ;;
  --status) MODE=status ;;
  --wait) MODE=wait; [ -n "${2:-}" ] && WAIT_SECS="$2" ;;
  --watch) MODE=watch; [ -n "${2:-}" ] && WATCH_SECS="$2" ;;
  --restart) MODE=restart ;;
  --print-service) MODE=print-service ;;
  --install-service) MODE=install-service ;;
  --remove-service) MODE=remove-service ;;
  --help | -h)
    awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
    exit 0
    ;;
  "") ;;
  *)
    echo "unknown argument: $1 (see --help)" >&2
    exit 64
    ;;
esac

# Diagnostics always go to stderr so --print keeps stdout to the endpoint alone.
log() { echo "$*" >&2; }
die() {
  local code="$1"
  shift
  # An error is never noise, not even under --print.
  echo "ERROR: $*" >&2
  exit "$code"
}

have_adb() { command -v adb >/dev/null 2>&1; }

# A wedged adb server is the usual "device vanished" fake: every command hangs
# until it is restarted. Bound every call so the script can decide.
adbs() { timeout "$ADB_TIMEOUT" adb "$@"; }

repair_adb() {
  have_adb || die 4 "adb is not installed"
  if [ "${1:-}" = force ] || ! adbs devices >/dev/null 2>&1; then
    log "restarting the adb server"
    adbs kill-server >/dev/null 2>&1
    adbs start-server >/dev/null 2>&1 || die 4 "could not start the adb server"
  fi
}

device_state() {
  local serial="$1"
  adbs devices 2>/dev/null | awk -v s="$serial" '$1 == s { print $2 }' | head -1
}

# The resolved endpoint lives here; the functions below set it instead of
# echoing so diagnostics and `--print` cannot mix on stdout.
FOUND=""

# Try one endpoint: connect, then require the device state to be usable.
try_endpoint() {
  local endpoint="$1" state
  [ -z "$endpoint" ] && return 1
  if [ "$(device_state "$endpoint")" = "device" ]; then
    FOUND="$endpoint"
    return 0
  fi
  adbs connect "$endpoint" >/dev/null 2>&1
  state="$(device_state "$endpoint")"
  case "$state" in
    device)
      FOUND="$endpoint"
      return 0
      ;;
    unauthorized)
      log "$endpoint is paired but its key is not authorized on the phone"
      return 3
      ;;
    offline)
      # A stale WireGuard path shows up as offline; drop the TCP session so the
      # next resolution round can re-establish it.
      adbs disconnect "$endpoint" >/dev/null 2>&1
      return 1
      ;;
  esac
  return 1
}

# A serial that already answers is the cheapest endpoint of all.
connected_endpoint() {
  local serial
  while read -r serial _; do
    case "$serial" in
      *:*) ;;
      *) continue ;;
    esac
    if [ "$(device_state "$serial")" = "device" ]; then
      FOUND="$serial"
      # Keep the cache warm from a live device too, so the next cold run does
      # not have to scan for the port again.
      remember_port "$serial"
      return 0
    fi
  done < <(adbs devices 2>/dev/null | tail -n +2)
  return 1
}

# The wireless-debugging port lives in a property when Termux sshd is up.
ssh_port() {
  local port
  [ -z "$SSH_HOST" ] && return 1
  port="$(timeout 6 ssh -o BatchMode=yes -o ConnectTimeout=4 "$SSH_HOST" \
    'getprop service.adb.tls.port; getprop service.adb.tcp.port' 2>/dev/null \
    | tr -d '\r' | grep -E '^[0-9]+$' | head -1)"
  [ -n "$port" ] || return 1
  echo "$port"
}

# mDNS only crosses the LAN, but it is free when the phone is at home.
mdns_port() {
  local host="$1"
  adbs mdns services 2>/dev/null \
    | awk -v h="$host" '$0 ~ h { n = split($0, p, ":"); print p[n] }' \
    | grep -E '^[0-9]+$' | head -1
}

# Last resort when sshd and mDNS are both unavailable: the ephemeral range the
# wireless-debugging daemon binds. A single connect scan is ~9 s on this link
# and reliable; splitting it across processes saturates the phone and drops
# SYNs, which is worse than the few seconds it saves. Recently seen ports are
# tried first, because a toggle usually lands near the previous one.
scan_for_endpoint() {
  local host="$1" start end port rc
  case "$SCAN" in 0 | off | false) return 1 ;; esac
  command -v nmap >/dev/null 2>&1 || return 1
  start="${SCAN_RANGE%-*}"
  end="${SCAN_RANGE#*-}"
  log "scooping $host $start-$end for the wireless-debugging port ..."
  for port in $(nmap -n -Pn -sT -p "$start-$end" --open -T4 --min-rate 6000 --max-retries 2 "$host" 2>/dev/null \
    | awk '/^[0-9]+\/tcp +open/ { split($1, a, "/"); print a[1] }'); do
    try_endpoint "$host:$port"
    rc=$?
    case "$rc" in
      0)
        remember_port "$FOUND"
        return 0
        ;;
      3) return 3 ;;
    esac
  done
  return 1
}

# Transports that the phone dropped after a port change linger as `offline`
# and make every later `adb devices` read look broken; clear them so the next
# resolution starts from a clean table.
drop_offline() {
  local serial state
  while read -r serial state _; do
    case "$serial:$state" in
      *:offline) adbs disconnect "$serial" >/dev/null 2>&1 ;;
    esac
  done < <(adbs devices 2>/dev/null | tail -n +2)
}

cache_port() {
  local port
  port="$(cat "$PORT_CACHE" 2>/dev/null || true)"
  [ -n "$port" ] && echo "$port"
}

remember_port() {
  local port="${1##*:}" history
  mkdir -p "$(dirname "$PORT_CACHE")" 2>/dev/null || return 0
  printf '%s\n' "$port" >"$PORT_CACHE" 2>/dev/null || true
  # Keep the last few ports: a toggle often re-picks one we have already seen,
  # and trying them first skips the nmap scoop entirely.
  history="$(cat "$PORT_CACHE.history" 2>/dev/null || true)"
  case " $history " in
    *" $port "*) ;;
    *) printf '%s\n' $port $history | head -6 >"$PORT_CACHE.history" 2>/dev/null || true ;;
  esac
}

known_ports() {
  cat "$PORT_CACHE" "$PORT_CACHE.history" 2>/dev/null | sort -n -u
}

# Endpoint resolution for one host, cheapest source first.
resolve_host() {
  local host="$1" port rc
  for port in $(known_ports) "$(ssh_port)" "$(mdns_port "$host")" "$TCP_PORT"; do
    [ -n "$port" ] || continue
    try_endpoint "$host:$port"
    rc=$?
    case "$rc" in
      0)
        remember_port "$FOUND"
        return 0
        ;;
      3) return 3 ;;
    esac
  done
  scan_for_endpoint "$host"
}

# systemd resolves user units against the config home its manager started with,
# which is not necessarily this shell's XDG_CONFIG_HOME (the vault sets a
# different one). Ask the manager, or a unit installed here is never found.
service_path() {
  local manager_home
  manager_home="$(systemctl --user show-environment 2>/dev/null | sed -n 's/^XDG_CONFIG_HOME=//p')"
  echo "${manager_home:-${XDG_CONFIG_HOME:-$HOME/.config}}/systemd/user/rls-adb-phone.service"
}

service_unit() {
  local self interval
  self="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
  interval="${ADB_PHONE_WATCH_SECS:-20}"
  cat <<UNIT
[Unit]
Description=Keep the S24 adb connection alive over WireGuard
After=network-online.target

[Service]
Type=simple
ExecStart=$self --watch $interval
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
UNIT
}

install_service() {
  local path name
  path="$(service_path)"
  name="$(basename "$path")"
  mkdir -p "$(dirname "$path")"
  service_unit >"$path"
  systemctl --user daemon-reload || die 5 "systemctl --user is unavailable"
  systemctl --user enable --now "$name" || die 5 "could not start $name"
  log "installed $path"
  systemctl --user --no-pager --lines=0 status "$name" | sed 's/^/  /' >&2
}

remove_service() {
  local path name
  path="$(service_path)"
  name="$(basename "$path")"
  systemctl --user disable --now "$name" >/dev/null 2>&1 || true
  rm -f "$path"
  systemctl --user daemon-reload >/dev/null 2>&1 || true
  log "removed $name"
}

resolve() {
  local host rc saw_auth=1
  if [ -n "${ADB_PHONE_ENDPOINT:-}" ]; then
    try_endpoint "$ADB_PHONE_ENDPOINT"
    return $?
  fi
  connected_endpoint && return 0
  for host in $HOSTS; do
    resolve_host "$host"
    rc=$?
    [ "$rc" -eq 0 ] && return 0
    [ "$rc" -eq 3 ] && saw_auth=3
  done
  return "$saw_auth"
}

report_status() {
  local host state line
  repair_adb
  echo "adb: $(adb version 2>/dev/null | head -1)"
  echo "hosts: $HOSTS"
  echo "cached port: $(cache_port || echo none)"
  echo "devices:"
  adbs devices -l 2>/dev/null | sed 's/^/  /'
  for host in $HOSTS; do
    if ping -c1 -W2 "$host" >/dev/null 2>&1; then
      line="reachable"
    else
      line="unreachable"
    fi
    state="$(device_state "$host:$TCP_PORT")"
    echo "  $host: $line${state:+, tcp:$TCP_PORT=$state}"
  done
}

connect_once() {
  local rc
  resolve
  rc=$?
  case "$rc" in
    0) ;;
    3) die 3 "the phone needs pairing: adb pair <host>:<pair-port> <code>" ;;
    *)
      die 2 "no adb endpoint on: $HOSTS — turn on Settings → Developer options → Wireless debugging on the phone (pair once with: adb pair <host>:<port> <code>)"
      ;;

  esac
  log "connected: $FOUND"
  echo "$FOUND"
}

case "$MODE" in
  status)
    report_status
    exit 0
    ;;
  restart)
    repair_adb force
    connect_once
    ;;
  print-service)
    service_unit
    ;;
  install-service)
    repair_adb
    install_service
    ;;
  remove-service)
    remove_service
    ;;
  print | connect)
    repair_adb
    connect_once
    ;;
  wait)
    repair_adb
    deadline=$((SECONDS + WAIT_SECS))
    endpoint=""
    until endpoint="$(connect_once 2>/dev/null)"; do
      [ "$SECONDS" -ge "$deadline" ] && die 2 "no adb endpoint after ${WAIT_SECS}s (wireless debugging off, or the pairing was dropped)"
      sleep 3
    done
    log "connected: $endpoint"
    echo "$endpoint"
    ;;
  watch)
    repair_adb
    log "watching the phone every ${WATCH_SECS}s (Ctrl-C to stop)"
    while :; do
      if connected_endpoint; then
        sleep "$WATCH_SECS"
        continue
      fi
      drop_offline
      if resolve; then
        log "$(date +%H:%M:%S) connected: $FOUND"
      else
        log "$(date +%H:%M:%S) no endpoint; retrying"
      fi
      sleep "$WATCH_SECS"
    done
    ;;
esac
