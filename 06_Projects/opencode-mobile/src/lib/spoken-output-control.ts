export interface SpokenOutputControlInput {
  speaking: boolean
  voiceEnabled: boolean
}

export interface SpokenOutputControl {
  showStop: boolean
}

// Pure control descriptor: playback stop is independent from mic/send state.
export function spokenOutputControl(input: SpokenOutputControlInput): SpokenOutputControl {
  return { showStop: input.voiceEnabled && input.speaking }
}
