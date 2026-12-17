export interface SpeechVoice {
  /** Stable engine id passed back to speakAsync. */
  id: string
  /** Engine display name; may be a technical id on Android. */
  name?: string
  /** BCP-47 language tag. */
  language?: string
  /** "male" | "female" | "unspecified" when the platform reports it. */
  gender?: string
}
