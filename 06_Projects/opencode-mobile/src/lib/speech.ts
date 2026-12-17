import { useState, useCallback, useRef, useEffect } from "react"
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition"
import { isBenignSpeechError } from "./speech-errors"

interface SpeechState {
  listening: boolean
  transcript: string
  error: string | null
}

interface SpeechActions {
  start: () => Promise<void>
  stop: () => void
  cancel: () => void
  /** Latest normalized input level (0..1) for the floating bubble. */
  level: () => number
  /** Epoch ms of the last voice activity, 0 before the first one. */
  lastVoiceAt: () => number
}

export function useSpeech(onResult: (text: string) => void, language = "en-US"): SpeechState & SpeechActions {
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState("")
  const [error, setError] = useState<string | null>(null)
  const pending = useRef("")
  // `abort()` is module-global on Android: it emits an "aborted" event even
  // when no recognition session is active. Only call it for a turn this hook
  // actually started, so another screen's cancel cannot be blamed on us.
  const levelRef = useRef(0)
  const lastVoiceRef = useRef(0)
  const listeningRef = useRef(false)
  const startedRef = useRef(false)
  const deliveredRef = useRef(false)

  useSpeechRecognitionEvent("start", () => {
    startedRef.current = true
    listeningRef.current = true
    deliveredRef.current = false
    setListening(true)
    setError(null)
    setTranscript("")
    pending.current = ""
  })

  useSpeechRecognitionEvent("end", () => {
    listeningRef.current = false
    startedRef.current = false
    setListening(false)
    // Deliver final transcript exactly once.
    const final = pending.current.trim()
    pending.current = ""
    setTranscript("")
    if (final && !deliveredRef.current) {
      deliveredRef.current = true
      onResult(final)
    }
  })

  useSpeechRecognitionEvent("volumechange", (event) => {
    // The module reports -2..10; below 0 is inaudible.
    const raw = typeof event.value === "number" ? event.value : 0
    levelRef.current = Math.max(0, Math.min(1, (raw + 2) / 12))
    if (levelRef.current > 0.08) lastVoiceRef.current = Date.now()
  })

  useSpeechRecognitionEvent("result", (event) => {
    const text = event.results[0]?.transcript || ""
    pending.current = text
    setTranscript(text)
  })

  useSpeechRecognitionEvent("error", (event) => {
    // "no-speech" and "aborted" aren't failures — see src/lib/speech-errors.ts.
    // These events are module-global: another screen's cleanup abort() lands
    // here too, and alerting on it blamed voice input the user never used.
    if (isBenignSpeechError(event.error)) {
      listeningRef.current = false
      startedRef.current = false
      pending.current = ""
      setTranscript("")
      setListening(false)
      return
    }
    // Ignore module-global errors not caused by a turn we started.
    if (!startedRef.current && !listeningRef.current) return
    listeningRef.current = false
    startedRef.current = false
    pending.current = ""
    setTranscript("")
    setError(event.message || event.error)
    setListening(false)
  })

  const start = useCallback(async () => {
    setError(null)
    setTranscript("")
    pending.current = ""
    deliveredRef.current = false
    const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
    if (!result.granted) {
      setError("Microphone permission denied")
      return
    }
    try {
      ExpoSpeechRecognitionModule.start({
        lang: language,
        interimResults: true,
        continuous: true,
        volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
      })
      startedRef.current = true
    } catch (err) {
      startedRef.current = false
      listeningRef.current = false
      setListening(false)
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [language])

  const stop = useCallback(() => {
    ExpoSpeechRecognitionModule.stop()
  }, [])

  const cancel = useCallback(() => {
    pending.current = ""
    deliveredRef.current = false
    if (listeningRef.current || startedRef.current) ExpoSpeechRecognitionModule.abort()
    listeningRef.current = false
    startedRef.current = false
    setListening(false)
    setTranscript("")
  }, [])

  // Stop the native recognition session when the screen unmounts — otherwise
  // the mic stays hot in the background. The same guard applies here.
  useEffect(() => {
    listeningRef.current = listening
  }, [listening])
  useEffect(() => {
    return () => {
      if (listeningRef.current) ExpoSpeechRecognitionModule.abort()
    }
  }, [])

  const level = useCallback(() => levelRef.current, [])
  const lastVoiceAt = useCallback(() => lastVoiceRef.current, [])

  return { listening, transcript, error, start, stop, cancel, level, lastVoiceAt }
}
