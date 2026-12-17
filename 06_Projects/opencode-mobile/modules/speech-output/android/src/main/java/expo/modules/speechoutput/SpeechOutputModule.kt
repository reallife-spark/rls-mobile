package expo.modules.speechoutput

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.speech.tts.TextToSpeech
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale

/**
 * Minimal spoken-output bridge: play Piper PCM wrapped as WAV, or speak text
 * with the platform TTS engine. No microphone permission is used here.
 * Framebuffer formats are fixed to the whisper Piper contract (22.05 kHz,
 * mono, signed 16-bit little endian).
 */
class SpeechOutputModule : Module() {
  private var tts: TextToSpeech? = null
  private var track: AudioTrack? = null

  override fun definition() = ModuleDefinition {
    Name("SpeechOutput")

    AsyncFunction("playPcmAsync") { encoded: String ->
      try {
        val bytes = Base64.decode(encoded, Base64.DEFAULT)
        // pcmToWav() writes a 44-byte RIFF header; anything shorter has no audio.
        if (bytes.size <= 44) return@AsyncFunction false
        val pcm = bytes.copyOfRange(44, bytes.size)
        track?.release()
        val min = AudioTrack.getMinBufferSize(
          PIPER_SAMPLE_RATE,
          AudioFormat.CHANNEL_OUT_MONO,
          AudioFormat.ENCODING_PCM_16BIT
        )
        val bufferSize = maxOf(min, pcm.size)
        val audioTrack = AudioTrack.Builder()
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
              .build()
          )
          .setAudioFormat(
            AudioFormat.Builder()
              .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
              .setSampleRate(PIPER_SAMPLE_RATE)
              .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
              .build()
          )
          .setBufferSizeInBytes(bufferSize)
          .setTransferMode(AudioTrack.MODE_STREAM)
          .build()
        audioTrack.play()
        audioTrack.write(pcm, 0, pcm.size)
        track = audioTrack
        true
      } catch (_: Exception) {
        false
      }
    }

    // OS fallback. Queued speech is deliberate: callers can stop() on mute or
    // unmount, and this module never speaks without an explicit JS call.
    AsyncFunction("speakAsync") { text: String, language: String, voiceId: String?, rate: Double?, pitch: Double? ->
      val engine = tts ?: return@AsyncFunction false
      if (text.isBlank()) return@AsyncFunction false
      try {
        engine.setLanguage(Locale.forLanguageTag(language))
        val wanted = voiceId?.takeIf { it.isNotBlank() }
        if (wanted != null) {
          engine.voices?.firstOrNull { it.name == wanted }?.let { engine.setVoice(it) }
        }
        engine.setSpeechRate((rate ?: 1.0).toFloat().coerceIn(0.1f, 3f))
        engine.setPitch((pitch ?: 1.0).toFloat().coerceIn(0.1f, 3f))
        engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "cockpit_spoken_output") == TextToSpeech.SUCCESS
      } catch (_: Exception) {
        false
      }
    }

    // Voice inventory for the settings picker. Android encodes voice gender in
    // the technical engine name; expose it so the UI can label rows readably.
    AsyncFunction("listVoicesAsync") {
      try {
        tts?.voices?.map { voice ->
          mapOf(
            "id" to voice.name,
            "name" to voice.name,
            "language" to voice.locale.toLanguageTag(),
            "gender" to voiceGender(voice.name)
          )
        } ?: emptyList<Map<String, String>>()
      } catch (_: Exception) {
        emptyList<Map<String, String>>()
      }
    }

    Function("stop") {
      try {
        tts?.stop()
        track?.stop()
        track?.release()
        track = null
      } catch (_: Exception) {
        // Stopping an absent engine is a no-op.
      }
    }

    OnCreate {
      val context = appContext.reactContext?.applicationContext
      if (context != null) {
        tts = TextToSpeech(context) { status ->
          if (status != TextToSpeech.SUCCESS) tts = null
        }
      }
    }

    OnDestroy {
      try {
        tts?.shutdown()
        track?.release()
      } catch (_: Exception) {
        // Teardown is best-effort; never crash the host on cleanup.
      }
      tts = null
      track = null
    }
  }

  companion object {
    const val PIPER_SAMPLE_RATE = 22050
  }

  private fun voiceGender(name: String): String = when {
    name.contains("female", ignoreCase = true) -> "female"
    name.contains("male", ignoreCase = true) -> "male"
    else -> "unspecified"
  }
}
