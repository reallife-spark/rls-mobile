// Pure formatting for the platform TTS voice list. Native modules expose raw
// voice records; this keeps the settings labels testable on this host without
// Android/iOS speech engines.

export interface SpeechVoiceOption {
  /** Stable id passed back to the native speak call. */
  id: string
  /** Engine-provided display name; Android ids are technical, iOS names are plain. */
  name?: string
  /** BCP-47 language tag. */
  language?: string
  /** "male" | "female" | "unspecified" when the platform reports it. */
  gender?: string
}

/** Human label for one voice row: "Samantha (en-US)" or "Female (en-US)". */
export function voiceOptionLabel(voice: SpeechVoiceOption, index = 0): string {
  const language = typeof voice.language === "string" ? voice.language.trim() : ""
  const suffix = language ? ` (${language})` : ""
  const name = friendlyName(voice.name)
  if (name) return `${name}${suffix}`
  const gender = genderLabel(voice.gender) || genderFromName(voice.name)
  if (gender) return `${gender}${suffix}`
  // A locale is clearer than a global list index; duplicates are numbered by
  // voiceOptionLabels, which sees the whole list.
  if (language) return language
  return `Voice ${index + 1}`
}

/** Label for the stored selection; unknown ids stay visible rather than silent. */
export function selectedVoiceLabel(
  voices: readonly SpeechVoiceOption[],
  id: string,
  systemDefaultLabel: string,
): string {
  if (!id) return systemDefaultLabel
  const index = voices.findIndex((voice) => voice.id === id)
  if (index === -1) return id
  return voiceOptionLabels(voices)[index]
}

/** Labels for the whole picker; repeated labels get a stable ordinal suffix. */
export function voiceOptionLabels(voices: readonly SpeechVoiceOption[]): string[] {
  const labels = voices.map((voice, index) => voiceOptionLabel(voice, index))
  const counts = new Map<string, number>()
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1)
  const seen = new Map<string, number>()
  return labels.map((label) => {
    if ((counts.get(label) ?? 0) === 1) return label
    const ordinal = (seen.get(label) ?? 0) + 1
    seen.set(label, ordinal)
    return `${label} · ${ordinal}`
  })
}

function friendlyName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : ""
  if (!name) return ""
  // Android ids look like `en-us-x-sfg#female_1-local`; showing them would
  // expose engine internals, so the locale/gender label is used instead.
  // Requiring two hyphens keeps plausible names such as "Mei-Jia" visible.
  if (name.includes("#") || /^[a-z]{2,3}-[a-z]{2,3}-/i.test(name)) return ""
  return name
}

function genderLabel(value: unknown): string {
  if (value === "male") return "Male"
  if (value === "female") return "Female"
  return ""
}

function genderFromName(value: unknown): string {
  if (typeof value !== "string") return ""
  const name = value.toLowerCase()
  // Check "female" first: it also contains "male".
  if (name.includes("female")) return "Female"
  if (name.includes("male")) return "Male"
  return ""
}
