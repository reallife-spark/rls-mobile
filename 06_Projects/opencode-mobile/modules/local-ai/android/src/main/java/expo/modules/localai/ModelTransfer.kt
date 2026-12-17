package expo.modules.localai

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CancellationException

/**
 * Model transfer: HTTPS download with resume, and SAF import.
 *
 * Both paths write to `<bundle>.part` and only rename on a verified size, so
 * an interrupted transfer can never be mistaken for an installed model — the
 * engine would otherwise map a truncated file and fail deep inside JNI.
 */
object ModelTransfer {
  @Volatile
  private var cancelRequested = false

  fun cancel() {
    cancelRequested = true
  }

  private const val CONNECT_TIMEOUT_MS = 30_000
  private const val READ_TIMEOUT_MS = 60_000
  private const val BUFFER_BYTES = 128 * 1024
  private const val PROGRESS_INTERVAL_MS = 200L
  private const val MAX_REDIRECTS = 6

  suspend fun download(
    url: String,
    target: File,
    expectedBytes: Long,
    onProgress: (received: Long, total: Long) -> Unit,
  ): Long = withContext(Dispatchers.IO) {
    cancelRequested = false
    target.parentFile?.mkdirs()
    val part = File(target.absolutePath + ".part")

    var currentUrl = url
    var redirects = 0
    while (true) {
      val connection = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = CONNECT_TIMEOUT_MS
        readTimeout = READ_TIMEOUT_MS
        setRequestProperty("User-Agent", "OpenCode-LocalAI/1.0")
        setRequestProperty("Accept", "*/*")
      }

      val existing = if (part.exists()) part.length() else 0L
      if (existing > 0) connection.setRequestProperty("Range", "bytes=$existing-")

      val code = connection.responseCode
      if (code in 300..399) {
        val location = connection.getHeaderField("Location")
        connection.disconnect()
        if (location.isNullOrBlank() || redirects++ >= MAX_REDIRECTS) {
          throw IOException("Model download redirect failed (HTTP $code)")
        }
        currentUrl = if (location.startsWith("http")) location else URL(URL(currentUrl), location).toString()
        continue
      }
      if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
        connection.disconnect()
        throw IOException("Model download failed with HTTP $code")
      }

      val appending = code == HttpURLConnection.HTTP_PARTIAL && existing > 0
      if (!appending) part.delete()

      val contentLength = connection.getHeaderFieldLong("Content-Length", -1L)
      val total = if (appending) {
        existing + contentLength.coerceAtLeast(0L)
      } else {
        contentLength.takeIf { it > 0 } ?: expectedBytes
      }

      try {
        connection.inputStream.use { input ->
          FileOutputStream(part, appending).use { output ->
            val buffer = ByteArray(BUFFER_BYTES)
            var received = if (appending) existing else 0L
            var lastEmit = 0L
            while (true) {
              if (cancelRequested) throw CancellationException("Model download cancelled")
              val read = input.read(buffer)
              if (read <= 0) break
              output.write(buffer, 0, read)
              received += read
              val now = System.currentTimeMillis()
              if (now - lastEmit >= PROGRESS_INTERVAL_MS) {
                lastEmit = now
                onProgress(received, total)
              }
            }
            output.flush()
            onProgress(received, total)
          }
        }
      } finally {
        connection.disconnect()
      }

      return@withContext finalize(part, target, expectedBytes, strictSize = true)
    }
    @Suppress("UNREACHABLE_CODE")
    throw IllegalStateException("unreachable")
  }

  suspend fun import(
    context: Context,
    uri: Uri,
    target: File,
    expectedBytes: Long,
    onProgress: (received: Long, total: Long) -> Unit,
  ): Long = withContext(Dispatchers.IO) {
    cancelRequested = false
    target.parentFile?.mkdirs()
    val part = File(target.absolutePath + ".part")
    part.delete()

    val source = context.contentResolver.openInputStream(uri)
      ?: throw IOException("The selected file could not be opened")

    source.use { input ->
      FileOutputStream(part, false).use { output ->
        val buffer = ByteArray(BUFFER_BYTES)
        var received = 0L
        var lastEmit = 0L
        while (true) {
          if (cancelRequested) throw CancellationException("Model import cancelled")
          val read = input.read(buffer)
          if (read <= 0) break
          output.write(buffer, 0, read)
          received += read
          val now = System.currentTimeMillis()
          if (now - lastEmit >= PROGRESS_INTERVAL_MS) {
            lastEmit = now
            onProgress(received, expectedBytes)
          }
        }
        output.flush()
        onProgress(received, expectedBytes)
      }
    }

    finalize(part, target, expectedBytes, strictSize = false)
  }

  /**
   * A model is accepted only when the file looks like a LiteRT-LM bundle
   * (the `LITE` magic). Seeds and imports can be any revision of a bundle, so
   * exact byte counts are enforced for downloads, where the catalog is
   * authoritative, and not for files the user already has.
   */
  private fun finalize(part: File, target: File, expectedBytes: Long, strictSize: Boolean): Long {
    val size = part.length()
    if (strictSize && expectedBytes > 0 && size != expectedBytes) {
      part.delete()
      throw IOException("Model size mismatch: got $size bytes, expected $expectedBytes")
    }
    if (!hasModelMagic(part)) {
      part.delete()
      throw IOException("The selected file is not a LiteRT-LM model bundle")
    }
    if (target.exists()) target.delete()
    if (!part.renameTo(target)) {
      throw IOException("The model file could not be moved into place")
    }
    return size
  }

  private fun hasModelMagic(file: File): Boolean =
    try {
      val header = ByteArray(4)
      file.inputStream().use { input ->
        if (input.read(header) != 4) return false
      }
      String(header, Charsets.US_ASCII) == "LITE"
    } catch (_: Exception) {
      false
    }
}
