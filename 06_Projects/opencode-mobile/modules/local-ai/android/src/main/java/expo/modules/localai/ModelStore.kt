package expo.modules.localai

import android.content.Context
import android.os.StatFs
import java.io.File

/**
 * Where model bundles live on disk.
 *
 * `getExternalFilesDir()` is used instead of `filesDir` on purpose: the
 * bundles are multi-gigabyte, they do not count against the app's internal
 * quota, and `adb push`/`cp` on the device can seed a model without any
 * runtime permission. Internal storage remains the fallback when external
 * storage is not mounted.
 */
object ModelStore {
  private const val ROOT = "models"

  /** How much headroom a download/import keeps free beyond the bundle size. */
  private const val HEADROOM_BYTES = 512L * 1024L * 1024L

  fun root(context: Context): File {
    val base = context.getExternalFilesDir(null) ?: context.filesDir
    val dir = File(base, ROOT)
    if (!dir.exists()) dir.mkdirs()
    return dir
  }

  fun dir(context: Context, modelId: String): File {
    val dir = File(root(context), sanitize(modelId))
    if (!dir.exists()) dir.mkdirs()
    return dir
  }

  fun file(context: Context, modelId: String, bundle: String): File =
    File(dir(context, modelId), File(bundle).name)

  /**
   * Catalog ids such as `qwen2.5-1.5b` are safe, but ids are user-visible
   * strings: never let one escape the models directory.
   */
  fun sanitize(modelId: String): String =
    modelId.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "model" }

  fun freeBytes(dir: File): Long =
    try {
      StatFs(dir.absolutePath).availableBytes
    } catch (_: Exception) {
      -1L
    }

  /**
   * A failed free-space check is not a refusal: `StatFs` can fail on unusual
   * volumes, and the write itself will report the real error.
   */
  fun hasRoom(dir: File, requiredBytes: Long): Boolean {
    if (requiredBytes <= 0) return true
    val free = freeBytes(dir)
    return free < 0 || free >= requiredBytes + HEADROOM_BYTES
  }
}
