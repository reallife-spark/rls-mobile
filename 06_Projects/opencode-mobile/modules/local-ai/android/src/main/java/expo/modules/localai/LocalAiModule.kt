package expo.modules.localai

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume
import java.io.File

/**
 * The Local AI runtime: model transfer, engine lifecycle and streaming
 * inference, backed by LiteRT-LM (`modules/local-ai`).
 *
 * Everything the JS side needs is an explicit function; nothing is inferred
 * from the presence of a file. A model is "installed" only when the bytes on
 * disk match the catalog size, and "ready" only when the engine answers.
 */
class LocalAiModule : Module() {
  private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private var pendingPick: CancellableContinuation<Uri?>? = null
  private var recorder: WavRecorder? = null

  override fun definition() = ModuleDefinition {
    Name("LocalAi")

    Events("onModelProgress", "onToken", "onRuntimeState")

    /**
     * Device facts the JS layer cannot get from `expo-device` (no SoC, no
     * ABI list, no free space). `supported` is false on ABIs the AAR has no
     * native library for, so the UI can say so instead of crashing in JNI.
     */
    AsyncFunction("getDeviceProfileAsync") {
      val context = appContext.reactContext ?: throw IllegalStateException("No Android context")
      val activityManager =
        context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val memoryInfo = ActivityManager.MemoryInfo().also { activityManager.getMemoryInfo(it) }
      mapOf(
        "supported" to runtimeSupported(),
        "abis" to Build.SUPPORTED_ABIS.toList(),
        "android" to Build.VERSION.RELEASE,
        "sdkInt" to Build.VERSION.SDK_INT,
        "totalRamBytes" to memoryInfo.totalMem,
        "cpuCores" to Runtime.getRuntime().availableProcessors(),
        "freeBytes" to ModelStore.freeBytes(ModelStore.root(context)),
      )
    }

    AsyncFunction("getRuntimeStateAsync") {
      EngineHost.snapshot() + mapOf("available" to runtimeSupported())
    }

    /** Files actually present, with their real size — never the catalog size. */
    AsyncFunction("listInstalledAsync") {
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, Any?>>()
      val root = ModelStore.root(context)
      val models = mutableListOf<Map<String, Any?>>()
      root.listFiles()?.forEach { dir ->
        if (!dir.isDirectory) return@forEach
        dir.listFiles()?.forEach { file ->
          if (!file.isFile || file.name.endsWith(".part")) return@forEach
          models.add(
            mapOf(
              "modelId" to dir.name,
              "bundle" to file.name,
              "bytes" to file.length(),
              "path" to file.absolutePath,
            ),
          )
        }
      }
      models
    }

    /**
     * HTTPS download with resume (`.part` + `Range`), progress events and a
     * size check. Fails before writing when the volume is too small, so a
     * 3.6 GB model never fills the disk and takes the rest of the app with it.
     */
    AsyncFunction("downloadModelAsync").SuspendBody<Map<String, Any?>, String, String, String, Double> {
        modelId, bundle, url, expectedBytes ->
      val context = appContext.reactContext ?: throw IllegalStateException("No Android context")
      val target = ModelStore.file(context, modelId, bundle)
      val expected = expectedBytes.toLong()
      if (!ModelStore.hasRoom(ModelStore.dir(context, modelId), expected)) {
        throw IllegalStateException("Not enough free space for this model")
      }
      val bytes = ModelTransfer.download(url, target, expected) { received, total ->
        sendEvent(
          "onModelProgress",
          mapOf(
            "modelId" to modelId,
            "received" to received,
            "total" to total,
            "fraction" to if (total > 0) received.toDouble() / total else 0.0,
          ),
        )
      }
      mapOf("bytes" to bytes, "path" to target.absolutePath)
    }

    AsyncFunction("cancelTransferAsync") {
      ModelTransfer.cancel()
    }

    AsyncFunction("deleteModelAsync").SuspendBody<Unit, String> { modelId ->
      val context = appContext.reactContext
      if (context != null) {
        if (EngineHost.modelId == modelId) EngineHost.unload(gpuMarker())
        ModelStore.dir(context, modelId).deleteRecursively()
      }
      Unit
    }

    /**
     * SAF import: the picker result arrives through [OnActivityResult], the
     * copy runs on IO, and the bundle magic is checked before the file is
     * accepted — a wrong file is rejected, not loaded.
     */
    AsyncFunction("importModelAsync").SuspendBody<Map<String, Any?>, String, String, Double> {
        modelId, bundle, expectedBytes ->
      val context = appContext.reactContext ?: throw IllegalStateException("No Android context")
      val uri = pickModelFile() ?: return@SuspendBody mapOf("cancelled" to true)
      val target = ModelStore.file(context, modelId, bundle)
      if (!ModelStore.hasRoom(ModelStore.dir(context, modelId), expectedBytes.toLong())) {
        throw IllegalStateException("Not enough free space for this model")
      }
      val bytes = ModelTransfer.import(context, uri, target, expectedBytes.toLong()) { received, total ->
        sendEvent(
          "onModelProgress",
          mapOf(
            "modelId" to modelId,
            "received" to received,
            "total" to total,
            "fraction" to if (total > 0) received.toDouble() / total else 0.0,
          ),
        )
      }
      mapOf("bytes" to bytes, "path" to target.absolutePath)
    }

    AsyncFunction("loadModelAsync").SuspendBody<Map<String, Any?>, String, String, Int, String?, Boolean> {
        modelId, path, maxNumTokens, systemInstruction, preferGpu ->
      val marker = gpuMarker()
      val state = EngineHost.load(modelId, path, maxNumTokens, systemInstruction, marker, preferGpu)
      sendEvent("onRuntimeState", state)
      state
    }

    /**
     * Clears the GPU crash guard so the next load tries the GPU again. Used by
     * the "Retry on GPU" action after a driver crash was detected.
     */
    AsyncFunction("resetGpuGuardAsync") {
      gpuMarker()?.delete()
    }

    AsyncFunction("unloadModelAsync").SuspendBody<Map<String, Any?>> {
      EngineHost.unload(gpuMarker())
      EngineHost.snapshot()
    }

    /**
     * Runs one turn and resolves when it ends. Tokens stream through
     * `onToken`; a stop from the UI resolves with `cancelled: true` rather
     * than rejecting, because stopping is a normal user action.
     */
    AsyncFunction("sendMessageAsync").SuspendBody<Map<String, Any?>, String, List<String>, List<String>> {
        text, imageUris, audioPaths ->
      val context = appContext.reactContext ?: throw IllegalStateException("No Android context")
      val images = imageUris.map { TgaImage.load(context, Uri.parse(it)) }
      val audio = audioPaths.map { path ->
        File(path).let { file ->
          if (!file.isFile) throw IllegalStateException("The recording is gone: $path")
          file.readBytes()
        }
      }
      val result = EngineHost.send(text, images, audio) { delta ->
        sendEvent("onToken", mapOf("text" to delta))
      }
      sendEvent("onRuntimeState", EngineHost.snapshot())
      result
    }

    AsyncFunction("startRecordingAsync") {
      val context = appContext.reactContext ?: throw IllegalStateException("No Android context")
      val active = recorder ?: WavRecorder(context).also { recorder = it }
      val file = active.start()
      mapOf("path" to file.absolutePath)
    }

    AsyncFunction("stopRecordingAsync") {
      val active = recorder ?: throw IllegalStateException("No recording is running")
      val (file, durationMs) = active.stop()
      mapOf("path" to file.absolutePath, "durationMs" to durationMs, "bytes" to file.length())
    }

    AsyncFunction("cancelRecordingAsync") {
      recorder?.cancel()
    }

    AsyncFunction("hasMicrophonePermissionAsync") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      (recorder ?: WavRecorder(context).also { recorder = it }).hasPermission()
    }

    AsyncFunction("cancelGenerationAsync") {
      EngineHost.cancel()
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != PICK_MODEL_REQUEST) return@OnActivityResult
      val continuation = pendingPick ?: return@OnActivityResult
      pendingPick = null
      val uri = if (payload.resultCode == Activity.RESULT_OK) payload.data?.data else null
      continuation.resume(uri)
    }

    OnDestroy {
      ModelTransfer.cancel()
      EngineHost.cancel()
      // Release the engine asynchronously: closing it must happen on the
      // engine thread, and OnDestroy itself is not a coroutine. The scope is
      // left alive on purpose so this last job can finish; the process owns it.
      recorder?.cancel()
      recorder = null
      ioScope.launch { EngineHost.unload(gpuMarker()) }
      pendingPick?.cancel()
      pendingPick = null
    }
  }

  /**
   * Opens the system document picker and suspends until the user picks a file
   * or backs out. The picker must be launched on the main thread; the module
   * itself never touches the UI otherwise.
   */
  private suspend fun pickModelFile(): Uri? {
    val activity = appContext.currentActivity ?: return null
    return suspendCancellableCoroutine { continuation ->
      pendingPick = continuation
      continuation.invokeOnCancellation { pendingPick = null }
      ioScope.launch {
        withContext(Dispatchers.Main) {
          val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
          }
          activity.startActivityForResult(intent, PICK_MODEL_REQUEST)
        }
      }
    }
  }

  /**
   * The guard lives in the app's external files directory so it survives a
   * process death and can be inspected with adb while diagnosing a driver
   * crash. It holds no user data.
   */
  private fun gpuMarker(): File? =
    appContext.reactContext?.let { context ->
      File(context.getExternalFilesDir(null) ?: context.filesDir, GPU_CRASH_MARKER)
    }

  private fun runtimeSupported(): Boolean =
    Build.SUPPORTED_ABIS.any { it == "arm64-v8a" || it == "x86_64" }

  private companion object {
    const val PICK_MODEL_REQUEST = 4721
    const val GPU_CRASH_MARKER = "local-ai-gpu.pending"
  }
}
