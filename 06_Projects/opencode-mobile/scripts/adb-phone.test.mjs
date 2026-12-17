// Behaviour gate for scripts/adb-phone.sh: the phone's wireless-debugging port
// is re-picked whenever the toggle flips, so the resolver order (already
// connected → cached port → ssh property → mDNS → scan → fixed port) and the
// "unauthorized" answer are what keep adb usable over WireGuard. The fake adb
// here speaks just enough of the protocol for the script to drive it.
import { test } from "node:test"
import assert from "node:assert/strict"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const script = join(root, "scripts", "adb-phone.sh")

const FAKE_ADB = `#!/usr/bin/env bash
dir="$FAKE_ADB_DIR"
cmd="\${1:-}"
[ $# -gt 0 ] && shift
case "$cmd" in
  devices)
    printf 'List of devices attached\\n'
    state="$(cat "$dir/state" 2>/dev/null || echo none)"
    if [ "$state" != none ]; then
      printf '%s\\t%s\\n' "$(cat "$dir/endpoint" 2>/dev/null)" "$state"
    fi
    printf '\\n'
    ;;
  connect)
    echo "connect $*" >>"$dir/calls"
    if [ "$1" = "$(cat "$dir/expected" 2>/dev/null)" ]; then
      cp "$dir/endpoint" "$dir/connected"
      cat "$dir/after" >"$dir/state"
    fi
    ;;
  disconnect)
    echo "disconnect $*" >>"$dir/calls"
    echo none >"$dir/state"
    ;;
  mdns) : ;;
  version) echo "Android Debug Bridge version 1.0.41" ;;
  *) : ;;
esac
exit 0
`

function harness({ state = "none", endpoint = "", expected = "", connected = "", after = "device", cached = "", history = "", port = "" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "adb-phone-"))
  const bin = join(dir, "bin")
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, "adb"), FAKE_ADB)
  chmodSync(join(bin, "adb"), 0o755)
  writeFileSync(join(dir, "state"), connected ? "device" : state)
  writeFileSync(join(dir, "endpoint"), endpoint || connected)
  writeFileSync(join(dir, "expected"), expected || endpoint)
  writeFileSync(join(dir, "after"), after)
  writeFileSync(join(dir, "calls"), "")
  if (cached) writeFileSync(join(dir, "port"), cached)
  if (history) writeFileSync(join(dir, "port.history"), history)
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    FAKE_ADB_DIR: dir,
    ADB_PHONE_SSH: "",
    ADB_PHONE_SCAN: "0",
    ADB_PHONE_HOSTS: "10.66.0.5",
    ADB_PHONE_TCP_PORT: port || "5555",
    ADB_PHONE_PORT_CACHE: join(dir, "port"),
    ADB_PHONE_TIMEOUT: "5",
  }
  const run = (args = ["--print"]) => spawnSync("bash", [script, ...args], { env, encoding: "utf8", timeout: 30_000 })
  const calls = () => readFileSync(join(dir, "calls"), "utf8")
  const cachedPort = () => {
    try {
      return readFileSync(join(dir, "port"), "utf8").trim()
    } catch {
      return ""
    }
  }
  return { dir, env, run, calls, cachedPort }
}

test("an already-connected device is reused without touching the port", () => {
  const h = harness({ connected: "10.66.0.5:40001" })
  const out = h.run()
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout.trim(), "10.66.0.5:40001")
  assert.equal(h.calls().trim(), "", "no connect call for a live device")
})

test("a cached port is tried first and refreshed on success", () => {
  const h = harness({ endpoint: "10.66.0.5:41234", expected: "10.66.0.5:41234", cached: "41234" })
  const out = h.run()
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout.trim(), "10.66.0.5:41234")
  assert.match(h.calls(), /connect 10\.66\.0\.5:41234/)
  assert.equal(h.cachedPort(), "41234")
})

test("a stale cached port falls through to the fixed port and is rewritten", () => {
  const h = harness({ endpoint: "10.66.0.5:40002", expected: "10.66.0.5:40002", cached: "40001", port: "40002" })
  const out = h.run()
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout.trim(), "10.66.0.5:40002")
  assert.match(h.calls(), /connect 10\.66\.0\.5:40001/)
  assert.match(h.calls(), /connect 10\.66\.0\.5:40002/)
  assert.equal(h.cachedPort(), "40002", "the working port must replace the stale cache")
})

test("an unauthorized device asks for pairing instead of retrying forever", () => {
  const h = harness({ endpoint: "10.66.0.5:41234", expected: "10.66.0.5:41234", cached: "41234", after: "unauthorized" })
  const out = h.run()
  assert.equal(out.status, 3, out.stderr)
  assert.match(out.stderr, /pairing/)
})

test("no endpoint and no scan is a clean failure, not a hang", () => {
  const h = harness({ port: "5555" })
  const out = h.run(["--print"])
  assert.equal(out.status, 2, out.stderr)
  assert.match(out.stderr, /no adb endpoint/)
})

test("--wait exits once a device appears", () => {
  const h = harness({ endpoint: "10.66.0.5:41234", expected: "10.66.0.5:41234", cached: "41234" })
  const out = h.run(["--wait", "5"])
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout.trim(), "10.66.0.5:41234")
})

test("a port seen before is tried before any scan", () => {
  const h = harness({ endpoint: "10.66.0.5:40011", expected: "10.66.0.5:40011", history: "40011\n38397\n" })
  const out = h.run()
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout.trim(), "10.66.0.5:40011")
  assert.doesNotMatch(out.stderr, /scooping/, "history hit must not fall through to nmap")
})

test("--print-service names this script and the interval, and installs nothing", () => {
  const h = harness({})
  const out = h.run(["--print-service"])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /ExecStart=.*scripts\/adb-phone\.sh --watch \d+/)
  assert.match(out.stdout, /WantedBy=default\.target/)
})
