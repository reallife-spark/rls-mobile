// Telemetry model for the cockpit strip. The daemon pushes real samples over
// /ws/telemetry; the offline fixture keeps the strip glanceable without a
// daemon and is always labelled "simulated" in the UI.
import { telemetry } from "./tokens"

export interface TelemetryProcess {
  name: string
  pid: number
  gpuMem?: string
}

export interface TelemetrySample {
  id: string
  role: string
  cpu: number
  gpu: number
  mem: number
  temp: number
  vram?: string
  cores?: number[]
  processes?: TelemetryProcess[]
  throttled?: boolean
  stale?: boolean
  simulated: boolean
}

const SEEDED = [
  { cpu: 62, gpu: 88, mem: 74, temp: 61 },
  { cpu: 41, gpu: 64, mem: 64, temp: 48 },
  { cpu: 57, gpu: 72, mem: 48, temp: 54 },
  { cpu: 28, gpu: 12, mem: 43, temp: 39 },
]

const SEEDED_CORES = [3, 5, 3, 4, 4, 4, 5, 4]

export function offlineTelemetrySamples(): TelemetrySample[] {
  return telemetry.nodes.map((node, index) => ({
    ...node,
    ...SEEDED[index],
    cores: SEEDED_CORES,
    processes: [],
    simulated: true,
  }))
}

function percent(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.min(100, Math.max(0, Math.round(number)))
}

function finiteNumber(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

function parseProcesses(value: unknown): TelemetryProcess[] {
  if (!Array.isArray(value)) return []
  const processes: TelemetryProcess[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue
    const record = entry as Record<string, unknown>
    const name = typeof record.name === "string" ? record.name.trim() : ""
    const pid = finiteNumber(record.pid)
    if (!name || pid === null) continue
    const process: TelemetryProcess = { name, pid }
    if (typeof record.gpuMem === "string" && record.gpuMem.trim()) process.gpuMem = record.gpuMem.trim()
    processes.push(process)
  }
  return processes.slice(0, 8)
}

function parseCores(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return value.map(percent).slice(0, 64)
}

/** Parse one daemon snapshot. Unknown or malformed entries are dropped so a
 *  partial daemon upgrade never blanks the strip. */
export function telemetrySamplesFromPayload(payload: unknown): TelemetrySample[] {
  if (!Array.isArray(payload)) return []
  const samples: TelemetrySample[] = []
  for (const entry of payload) {
    if (!entry || typeof entry !== "object") continue
    const record = entry as Record<string, unknown>
    const id = typeof record.id === "string" ? record.id.trim() : ""
    if (!id) continue
    const sample: TelemetrySample = {
      id,
      role: typeof record.role === "string" ? record.role : id,
      cpu: percent(record.cpu),
      gpu: percent(record.gpu),
      mem: percent(record.mem),
      temp: Math.round(finiteNumber(record.temp) ?? 0),
      cores: parseCores(record.cores),
      processes: parseProcesses(record.processes),
      simulated: false,
    }
    if (typeof record.vram === "string" && record.vram.trim()) sample.vram = record.vram.trim()
    if (record.throttled === true) sample.throttled = true
    if (record.stale === true) sample.stale = true
    samples.push(sample)
  }
  return samples
}

/** Parse a WebSocket frame. RN delivers text frames as strings; a daemon can
 *  also send an already-parsed array in tests. */
export function telemetrySamplesFromEvent(data: unknown): TelemetrySample[] {
  if (typeof data !== "string") return telemetrySamplesFromPayload(data)
  try {
    return telemetrySamplesFromPayload(JSON.parse(data))
  } catch {
    return []
  }
}

/** Verbose htop-style detail: headline metrics, VRAM, thermal state, per-core
 *  load and the top processes. Every node gets the same depth. */
export function telemetryDetailLines(sample: TelemetrySample): string[] {
  const lines = [
    `CPU ${sample.cpu}% · GPU ${sample.gpu}% · MEM ${sample.mem}% · TEMP ${sample.temp}°C`,
  ]
  if (sample.vram) lines.push(`VRAM ${sample.vram}`)
  if (sample.throttled) lines.push("thermal throttle")
  else if (!sample.simulated) lines.push("thermal nominal")
  if (sample.stale) lines.push("stale sample")

  const cores = sample.cores ?? []
  for (let start = 0; start < cores.length; start += 8) {
    const row = cores.slice(start, start + 8).map((value, offset) => `C${start + offset} ${value}%`)
    lines.push(row.join("  "))
  }

  for (const process of (sample.processes ?? []).slice(0, 8)) {
    lines.push(process.gpuMem ? `${process.name} #${process.pid} ${process.gpuMem}` : `${process.name} #${process.pid}`)
  }

  lines.push(sample.simulated ? "simulated — no daemon samples" : "live — daemon samples")
  return lines
}
