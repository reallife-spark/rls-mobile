import { useCallback, useEffect, useRef, useState } from "react"
import { useEvents } from "../stores/events"
import { abortedSessions, useSessions } from "../stores/sessions"
import { useSettings } from "../stores/settings"
import { piperUrlForCapabilities } from "./cockpit/daemon"
import { useDaemonCapabilities } from "./use-daemon-capabilities"
import { latestAssistantText, shouldSpeakOnIdle, type SessionStatusName } from "./spoken-output"
import { speakAnswer, stopSpokenAudio } from "./voice-output"

export interface SpokenOutputState {
  speaking: boolean
  stop: () => void
}

/**
 * Speaks a finished assistant turn once. The state machine deliberately does
 * not key on `idle` alone: cancelled and errored runs also end idle, and the
 * existing aborted/errored marks are reused to reject them.
 */
export function useSpokenOutput(sessionID?: string): SpokenOutputState {
  const voiceEnabled = useSettings((s) => s.voiceEnabled)
  const piperUrl = useSettings((s) => s.piperUrl)
  const language = useSettings((s) => s.voiceLanguage)
  const voiceType = useSettings((s) => s.voiceType)
  const voiceRate = useSettings((s) => s.voiceRate)
  const voicePitch = useSettings((s) => s.voicePitch)
  const capabilities = useDaemonCapabilities()
  const status = useEvents((s) => (sessionID ? s.sessionStatus[sessionID]?.type : undefined))
  const errored = useEvents((s) => (sessionID ? !!s.sessionErrors[sessionID] : false))
  const messages = useSessions((s) => s.messages)
  const parts = useSessions((s) => s.parts)
  const [speaking, setSpeaking] = useState(false)
  const turn = useRef(0)

  const stop = useCallback(() => {
    turn.current += 1
    stopSpokenAudio()
    setSpeaking(false)
  }, [])

  const previous = useRef<SessionStatusName>(status)
  // Switching sessions is not a completion: re-anchor before the status effect.
  useEffect(() => {
    previous.current = status
    // eslint-disable-next-line react-hooks/exhaustive-deps -- status is intentionally sampled only on session change
  }, [sessionID])

  useEffect(() => {
    const before = previous.current
    previous.current = status
    if (!voiceEnabled) return
    if (!shouldSpeakOnIdle({
      previous: before,
      current: status,
      aborted: !!sessionID && abortedSessions.has(sessionID),
      errored,
      enabled: voiceEnabled,
      hasText: !!latestAssistantText(messages, parts),
    })) return

    const id = ++turn.current
    setSpeaking(true)
    void speakAnswer(latestAssistantText(messages, parts), {
      enabled: voiceEnabled,
      canSynthesize: capabilities.synthesize,
      piperUrl: piperUrlForCapabilities(capabilities, piperUrl),
      language,
      voiceType,
      rate: voiceRate,
      pitch: voicePitch,
    }).finally(() => {
      if (turn.current === id) setSpeaking(false)
    })
  }, [status, errored, voiceEnabled, capabilities, piperUrl, language, voiceType, voiceRate, voicePitch, messages, parts, sessionID])

  useEffect(() => {
    if (!voiceEnabled) stop()
  }, [voiceEnabled, stop])

  useEffect(() => () => stop(), [stop])

  return { speaking, stop }
}
