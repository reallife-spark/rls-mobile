package expo.modules.localai

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max

/**
 * Images enter the runtime as 32-bit BGRA TGA bytes, not JPEG/PNG.
 *
 * That is what Gallery feeds LiteRT-LM's vision adapter
 * (`ImageUtils.encodeTga`), and matching it keeps our path inside the shape
 * the model actually validates. The image is downscaled first: a 12 MP photo
 * would cost a large share of the 8 K window for no benefit, so the longer
 * edge is capped at [MAX_EDGE_PX].
 */
object TgaImage {
  private const val MAX_EDGE_PX = 1024

  fun load(context: Context, uri: Uri): ByteArray {
    val resolver = context.contentResolver

    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
      throw IOException("The selected image could not be read")
    }

    val options = BitmapFactory.Options().apply {
      inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight)
    }
    val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw IOException("The selected image could not be decoded")

    val longest = max(decoded.width, decoded.height)
    val bitmap = if (longest > MAX_EDGE_PX) {
      val scale = MAX_EDGE_PX.toFloat() / longest
      Bitmap.createScaledBitmap(
        decoded,
        (decoded.width * scale).toInt().coerceAtLeast(1),
        (decoded.height * scale).toInt().coerceAtLeast(1),
        true,
      ).also { if (it !== decoded) decoded.recycle() }
    } else {
      decoded
    }

    return try {
      encode(bitmap)
    } finally {
      bitmap.recycle()
    }
  }

  private fun sampleSize(width: Int, height: Int): Int {
    var sample = 1
    while (max(width / sample, height / sample) > MAX_EDGE_PX * 2) sample *= 2
    return sample
  }

  /** Mirrors Gallery's encoder: ID length 2 (padding), top-down, 32-bit BGRA. */
  fun encode(bitmap: Bitmap): ByteArray {
    val width = bitmap.width
    val height = bitmap.height
    val pixels = IntArray(width * height)
    bitmap.getPixels(pixels, 0, width, 0, 0, width, height)

    val tga = ByteArray(20 + width * height * 4)
    val buffer = ByteBuffer.wrap(tga).order(ByteOrder.LITTLE_ENDIAN)
    tga[0] = 2 // ID length: two padding bytes
    tga[2] = 2 // uncompressed true-colour
    tga[12] = (width and 0xFF).toByte()
    tga[13] = ((width shr 8) and 0xFF).toByte()
    tga[14] = (height and 0xFF).toByte()
    tga[15] = ((height shr 8) and 0xFF).toByte()
    tga[16] = 32
    tga[17] = 0x28 // top-down, 8 alpha bits
    tga[18] = 0
    tga[19] = 0
    buffer.position(20)
    buffer.asIntBuffer().put(pixels)
    return tga
  }
}
