import { daemonSocket } from "../../lib/cockpit/daemon-client"
import { useEffect, useMemo, useState } from "react"
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from "react-native"
import { ghColors, telemetry, typography } from "../../lib/cockpit/tokens"
import {
  offlineTelemetrySamples,
  telemetryDetailLines,
  telemetrySamplesFromEvent,
  type TelemetrySample,
} from "../../lib/cockpit/telemetry"
import { Badge } from "./Badge"

interface TelemetryStripProps {
  samples?: TelemetrySample[]
  daemonUrl?: string
  testID?: string
}

function telemetryWebSocketUrl(daemonUrl: string): string {
  const base = daemonUrl.replace(/\/+$/, "")
  return `${base.replace(/^http:/, "ws:").replace(/^https:/, "wss:")}/ws/telemetry`
}

/** 38 px strip with the same four cluster pills as rls-ui. The daemon's
 *  /ws/telemetry stream replaces the offline fixture when reachable; tapping
 *  a pill expands a verbose htop-style panel in-flow, so the strip never
 *  hides any navigation menu. */
export function TelemetryStrip({ samples, daemonUrl, testID }: TelemetryStripProps) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [liveSamples, setLiveSamples] = useState<TelemetrySample[]>([])
  const [live, setLive] = useState(false)
  const fallback = useMemo(() => samples ?? offlineTelemetrySamples(), [samples])
  const effective = liveSamples.length ? liveSamples : fallback
  const selected = effective.find((sample) => sample.id === expanded)

  useEffect(() => {
    setLiveSamples([])
    setLive(false)
    if (!daemonUrl) return
    let closed = false
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
      if (!closed) retry = setTimeout(connect, 3000)
    }
    const connect = () => {
      if (closed) return
      void (async () => {
        let ws: WebSocket
        try {
          ws = await daemonSocket(telemetryWebSocketUrl(daemonUrl))
        } catch {
          schedule()
          return
        }
        if (closed) {
          ws.close()
          return
        }
        socket = ws
        attach(ws)
      })()
    }
    const attach = (ws: WebSocket) => {
      ws.onopen = () => {
        if (!closed) setLive(true)
      }
      ws.onmessage = (event) => {
        if (closed) return
        const parsed = telemetrySamplesFromEvent(event.data)
        if (!parsed.length) return
        setLiveSamples(parsed)
        setLive(true)
      }
      ws.onclose = () => {
        socket = null
        if (!closed) {
          setLive(false)
          schedule()
        }
      }
    }
    connect()
    return () => {
      closed = true
      if (retry) clearTimeout(retry)
      socket?.close()
    }
  }, [daemonUrl])

  return (
    <View testID={testID ?? "telemetry-strip"}>
      <View style={s.strip}>
        {effective.map((sample) => (
          <TouchableOpacity
            key={sample.id}
            testID={`telemetry-pill-${sample.id}`}
            accessibilityRole="button"
            accessibilityLabel={sample.role}
            onPress={() => setExpanded((prev) => (prev === sample.id ? null : sample.id))}
            style={s.pill}
          >
            <View style={s.pillId}>
              <View style={[s.dot, { backgroundColor: live ? ghColors.green : ghColors.muted }]} />
              <Text style={s.node} numberOfLines={1}>
                {sample.id}
              </Text>
            </View>
            <Text style={s.metrics} numberOfLines={1}>
              C {sample.cpu}% <Text style={s.gpu}>G {sample.gpu}%</Text>
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {selected && (
        <View style={s.detailPanel} testID="telemetry-detail">
          <View style={s.detailHeader}>
            <Text style={s.detailTitle}>{selected.id}</Text>
            <Badge
              label={selected.stale ? "stale" : selected.simulated ? "offline" : "live"}
              tone={selected.stale ? "amber" : selected.simulated ? "muted" : "green"}
            />
          </View>
          <ScrollView style={s.detailScroll} contentContainerStyle={s.detailContent} nestedScrollEnabled>
            {telemetryDetailLines(selected).map((line, index) => (
              <Text key={`${index}-${line}`} style={s.detailText}>
                {line}
              </Text>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  strip: {
    height: telemetry.stripHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: ghColors.border,
    backgroundColor: ghColors.panel,
  },
  pill: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderWidth: 1,
    borderColor: ghColors.border,
    borderRadius: 4,
    backgroundColor: ghColors.bg,
  },
  pillId: { flexDirection: "row", alignItems: "center", gap: 3 },
  dot: { width: 6, height: 6, borderRadius: 3, flexShrink: 0 },
  node: { flexShrink: 0, fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.text },
  metrics: { flexShrink: 1, fontFamily: typography.mono, fontSize: typography.badge, color: ghColors.muted },
  gpu: { color: ghColors.accent },
  detailPanel: {
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: ghColors.border,
    backgroundColor: ghColors.elevated,
  },
  detailHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  detailTitle: { fontFamily: typography.mono, fontSize: typography.detail, fontWeight: "700", color: ghColors.text },
  detailScroll: { maxHeight: 220 },
  detailContent: { gap: 2 },
  detailText: { fontFamily: typography.mono, fontSize: typography.detail, color: ghColors.text },
})
