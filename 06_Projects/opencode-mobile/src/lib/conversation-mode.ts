// Pure hands-free conversation loop for the cockpit chat leaf.
//
// Conversation mode keeps one turn in flight: speak -> final transcript ->
// send -> assistant replies -> speak -> listen again. The component owns the
// effects (start/stop recognition, send, toggle); this module only decides the
// next step so the loop can be tested without React Native or a microphone.

export type ConversationSessionStatus = "idle" | "busy" | "retry" | string | undefined

export interface ConversationGate {
  /** Conversation mode is on. */
  enabled: boolean
  /** The last turn was aborted; never auto-listen or auto-send after it. */
  aborted: boolean
  /** The last turn errored; stop rather than loop on a broken turn. */
  errored: boolean
  listening: boolean
  sending: boolean
  speaking: boolean
  sessionStatus: ConversationSessionStatus
  /** A final transcript is waiting to be sent. */
  hasTranscript: boolean
  /** The configured silence window has passed since the last voice activity. */
  silenceElapsed: boolean
}

export type ConversationStep = "none" | "send" | "listen" | "stop"

/** Decide the single next step of the conversation loop. */
export function nextConversationStep(gate: ConversationGate): ConversationStep {
  if (!gate.enabled) return "none"
  if (gate.aborted || gate.errored) return "stop"
  if (gate.listening) return "none"

  // A pending transcript waits until the agent is free and speech finished, so
  // the loop never talks over itself.
  if (gate.hasTranscript) {
    if (gate.sending || gate.speaking || gate.sessionStatus === "busy" || gate.sessionStatus === "retry") {
      return "none"
    }
    // Turn-based mode: wait out the silence window so a pause mid-sentence is
    // not treated as the end of the turn.
    return gate.silenceElapsed ? "send" : "none"
  }

  if (gate.sending || gate.speaking) return "none"
  if (gate.sessionStatus === "busy" || gate.sessionStatus === "retry") return "none"
  // Reopen the mic after a completed turn. An unknown status means no run has
  // been reported yet (fresh app/session), which is idle for our purposes —
  // otherwise switching the mode on would wait for an event that never comes.
  return gate.sessionStatus === "idle" || gate.sessionStatus === undefined ? "listen" : "none"
}

export function conversationLabelKey(enabled: boolean): string {
  return enabled ? "cockpit.voice.conversationOn" : "cockpit.voice.conversationOff"
}
