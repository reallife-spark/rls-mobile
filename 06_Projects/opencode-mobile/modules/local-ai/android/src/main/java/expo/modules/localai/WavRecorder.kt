package expo.modules.localai

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.core.content.ContextCompat
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile

/**
 * Microphone capture for the local model's audio input.
 *
 * The engine wants a WAV clip, and Gallery feeds it 16 kHz mono PCM built from
 * its own recorder. Recording straight to a WAV file avoids a transcoder
 * dependency (AAC -> PCM would need MediaCodec) and gives a format every
 * audio-capable bundle accepts.
 */
class WavRecorder(private val context: Context) {
  private var record: AudioRecord? = null
  private var thread: Thread? = null
  private var file: File? = null
  private var bytesWritten = 0L
  private var startedAt = 0L

  @Volatile
  private var running = false

  val isRecording: Boolean
    get() = running

  fun hasPermission(): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
      PackageManager.PERMISSION_GRANTED

  fun start(): File {
    if (running) throw IllegalStateException("A recording is already running")
    if (!hasPermission()) throw IllegalStateException("Microphone permission is not granted")

    val sampleRate = SAMPLE_RATE
    val minBuffer = AudioRecord.getMinBufferSize(sampleRate, CHANNEL, ENCODING)
    if (minBuffer <= 0) throw IOException("The microphone cannot record at $sampleRate Hz")

    val bufferSize = minBuffer * 4
    val recorder = AudioRecord(MediaRecorder.AudioSource.MIC, sampleRate, CHANNEL, ENCODING, bufferSize)
    if (recorder.state != AudioRecord.STATE_INITIALIZED) {
      recorder.release()
      throw IOException("The microphone could not be opened")
    }

    val dir = File(context.cacheDir, "recordings").apply { mkdirs() }
    val target = File(dir, "rec-${System.currentTimeMillis()}.wav")
    file = target
    bytesWritten = 0
    startedAt = System.currentTimeMillis()

    FileOutputStream(target).use { output ->
      output.write(ByteArray(WAV_HEADER_BYTES))
    }

    val output = FileOutputStream(target, true)
    recorder.startRecording()
    running = true
    record = recorder
    thread = Thread({
      val buffer = ByteArray(bufferSize)
      try {
        while (running) {
          val read = recorder.read(buffer, 0, buffer.size)
          if (read <= 0) continue
          output.write(buffer, 0, read)
          bytesWritten += read
        }
      } catch (_: Throwable) {
        // A device that stops delivering frames ends the clip; the file stays valid.
      } finally {
        try {
          output.close()
        } catch (_: Throwable) {
        }
      }
    }, "local-ai-mic").also { it.start() }

    return target
  }

  /** Stops the clip, patches the WAV header and returns the finished file. */
  fun stop(): Pair<File, Long> {
    val target = file ?: throw IllegalStateException("No recording is running")
    running = false
    try {
      record?.stop()
    } catch (_: Throwable) {
    }
    try {
      thread?.join(2_000)
    } catch (_: InterruptedException) {
    }
    record?.release()
    record = null
    thread = null
    file = null

    writeHeader(target, bytesWritten)
    val durationMs = if (startedAt > 0) System.currentTimeMillis() - startedAt else 0L
    return target to durationMs
  }

  fun cancel() {
    running = false
    try {
      record?.stop()
    } catch (_: Throwable) {
    }
    record?.release()
    record = null
    thread = null
    file?.delete()
    file = null
  }

  private fun writeHeader(target: File, dataBytes: Long) {
    if (dataBytes <= 0) {
      target.delete()
      throw IllegalStateException("The recording was empty")
    }
    RandomAccessFile(target, "rw").use { out ->
      out.seek(0)
      out.writeBytes("RIFF")
      out.writeIntLe((36 + dataBytes).toInt())
      out.writeBytes("WAVE")
      out.writeBytes("fmt ")
      out.writeIntLe(16) // PCM chunk size
      out.writeShortLe(1) // PCM
      out.writeShortLe(1) // mono
      out.writeIntLe(SAMPLE_RATE)
      out.writeIntLe(SAMPLE_RATE * 2) // byte rate
      out.writeShortLe(2) // block align
      out.writeShortLe(16) // bits per sample
      out.writeBytes("data")
      out.writeIntLe(dataBytes.toInt())
    }
  }

  private fun RandomAccessFile.writeIntLe(value: Int) {
    write(value and 0xFF)
    write((value shr 8) and 0xFF)
    write((value shr 16) and 0xFF)
    write((value shr 24) and 0xFF)
  }

  private fun RandomAccessFile.writeShortLe(value: Int) {
    write(value and 0xFF)
    write((value shr 8) and 0xFF)
  }

  private companion object {
    const val SAMPLE_RATE = 16_000
    const val CHANNEL = AudioFormat.CHANNEL_IN_MONO
    const val ENCODING = AudioFormat.ENCODING_PCM_16BIT
    const val WAV_HEADER_BYTES = 44
  }
}
