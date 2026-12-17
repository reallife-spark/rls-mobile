package expo.modules.localai

import android.util.Log
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.SamplerConfig
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.CancellationException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors

/**
 * Owns the single LiteRT-LM engine and conversation.
 *
 * One engine at a time is deliberate: a second multi-gigabyte model in memory
 * would blow the 11 GB shared budget on this phone, and the UI only ever
 * talks to the selected model. Every engine call is serialized on one thread,
 * because the JNI layer is not documented as thread-safe and interleaving
 * load/send on different threads is the one race we cannot test cheaply.
 */
object EngineHost {
  private val dispatcher =
    Executors.newSingleThreadExecutor { runnable -> Thread(runnable, "local-ai-engine") }
      .asCoroutineDispatcher()

  private var engine: Engine? = null
  private var conversation: Conversation? = null

  @Volatile
  var backend: String? = null
    private set

  @Volatile
  var modelId: String? = null
    private set

  @Volatile
  var lastError: String? = null
    private set

  val loaded: Boolean
    get() = engine != null && conversation != null

  fun snapshot(): Map<String, Any?> = mapOf(
    "loaded" to loaded,
    "backend" to backend,
    "modelId" to modelId,
    "error" to lastError,
  )

  /**
   * Loads [modelPath] on the GPU and falls back to the CPU when GPU
   * initialization throws. The fallback is part of the contract (ADR 0007):
   * a phone without a usable OpenCL/Vulkan path still runs, and the UI reports
   * which backend actually took the work.
   *
   * [gpuMarker] is a crash guard, not a preference. It is written to disk
   * before the GPU engine is created and deleted only after the GPU engine is
   * up. A driver crash (SIGSEGV inside the vendor GPU driver, which no Kotlin
   * `try` can catch) therefore leaves the marker behind, and the next load
   * skips the GPU instead of crashing the app again on every start.
   */
  suspend fun load(
    modelId: String,
    modelPath: String,
    maxNumTokens: Int,
    systemInstruction: String?,
    gpuMarker: File?,
    preferGpu: Boolean,
  ): Map<String, Any?> = withContext(dispatcher) {
    closeInternal()
    lastError = null

    val file = File(modelPath)
    if (!file.isFile) throw IllegalStateException("Model file not found: $modelPath")

    val gpuBlocked = gpuMarker?.exists() == true
    Log.d(
      "LocalAi",
      "load model=$modelId gpuBlocked=$gpuBlocked preferGpu=$preferGpu marker=${gpuMarker?.absolutePath}",
    )
    // The CPU is the default. The Adreno Vulkan driver on this phone faults
    // (SIGSEGV in vkCreateComputePipelines) a second or two after a GPU engine
    // reports ready, which no Kotlin try/catch can survive, so the GPU is an
    // explicit opt-in and a previous crash blocks it until the user retries.
    val gpuAllowed = preferGpu && !gpuBlocked
    if (preferGpu && gpuBlocked) {
      lastError = "The GPU driver crashed during a previous load; using the CPU."
    }

    var failure: Throwable? = null
    for (accelerator in if (gpuAllowed) listOf("gpu", "cpu") else listOf("cpu")) {
      val useGpu = accelerator == "gpu"
      try {
        if (useGpu) gpuMarker?.writeText("pending")

        val mainBackend = if (useGpu) Backend.GPU() else Backend.CPU()
        val config = EngineConfig(
          modelPath = modelPath,
          backend = mainBackend,
          // Gallery only wires the extra backends when the model actually
          // takes that input; a vision backend for a text-only bundle makes
          // the runtime compile pipelines it does not need.
          visionBackend = if (fileSupportsVision(modelId)) mainBackend else null,
          // Gallery pins audio to CPU for the Gemma 3n family; keep that rule.
          audioBackend = if (fileSupportsAudio(modelId)) Backend.CPU() else null,
          maxNumTokens = maxNumTokens,
          // Gallery leaves this null unless the model was pushed to
          // /data/local/tmp; XNNPack still caches next to the model file.
          cacheDir = null,
        )
        val created = Engine(config)
        try {
          created.initialize()
        } catch (t: Throwable) {
          created.close()
          throw t
        }
        val session = created.createConversation(
          ConversationConfig(
            systemInstruction = systemInstruction
              ?.takeIf { it.isNotBlank() }
              ?.let { Contents.of(it) },
            samplerConfig = SamplerConfig(topK = 64, topP = 0.95, temperature = 1.0),
          ),
        )
        engine = created
        conversation = session
        backend = accelerator
        this@EngineHost.modelId = modelId
        // The marker stays while a GPU engine is alive: the crash observed on
        // this phone happens after initialization, so clearing it here would
        // let the next launch crash again. Only an explicit unload clears it.
        Log.d("LocalAi", "engine ready on $accelerator")
        return@withContext snapshot() + mapOf("tokenCount" to 0)
      } catch (t: Throwable) {
        Log.w("LocalAi", "${accelerator.uppercase()} init failed: ${t.message}", t)
        if (useGpu) gpuMarker?.delete()
        failure = t
        lastError = "${if (useGpu) "GPU" else "CPU"} init failed: ${t.message ?: t::class.java.simpleName}"
      }
    }

    throw IllegalStateException(
      failure?.message ?: "The model could not be loaded on this device",
      failure,
    )
  }

  /**
   * Modalities come from the catalog, but the engine only needs to know what
   * the bundle can consume. Gemma 4 E2B/E4B and Gemma 3n take image and audio;
   * the small Gemma 3 and Qwen bundles are text-only.
   */
  private fun fileSupportsVision(modelId: String): Boolean =
    modelId.startsWith("gemma-4-") || modelId.startsWith("gemma-3n-")

  private fun fileSupportsAudio(modelId: String): Boolean =
    modelId.startsWith("gemma-4-") || modelId.startsWith("gemma-3n-")

  suspend fun send(
    text: String,
    images: List<ByteArray>,
    audio: List<ByteArray>,
    onToken: (String) -> Unit,
  ): Map<String, Any?> = withContext(dispatcher) {
    val session = conversation
      ?: throw IllegalStateException("No model is loaded")

    val done = CountDownLatch(1)
    var failure: Throwable? = null
    var cancelled = false

    // Images and audio go ahead of the text so the model reads the prompt as
    // the question about them, which is the ordering Gallery uses.
    val parts = buildList {
      images.forEach { add(Content.ImageBytes(it)) }
      audio.forEach { add(Content.AudioBytes(it)) }
      if (text.isNotBlank()) add(Content.Text(text))
    }

    session.sendMessageAsync(
      Contents.of(parts),
      object : MessageCallback {
        override fun onMessage(message: Message) {
          val delta = message.toString()
          if (delta.isNotEmpty()) onToken(delta)
        }

        override fun onDone() {
          done.countDown()
        }

        override fun onError(throwable: Throwable) {
          if (throwable is CancellationException) {
            cancelled = true
          } else {
            failure = throwable
          }
          done.countDown()
        }
      },
    )

    done.await()

    failure?.let { throw IllegalStateException(it.message ?: "Generation failed", it) }
    mapOf("cancelled" to cancelled, "tokenCount" to session.getTokenCount())
  }

  /**
   * Stops the current turn. `cancelProcess` unblocks the suspended JNI call
   * and surfaces as [CancellationException] in the callback above, which is a
   * normal stop rather than an error.
   */
  fun cancel() {
    try {
      conversation?.cancelProcess()
    } catch (_: Throwable) {
      // Nothing to cancel, or the conversation already closed.
    }
  }

  suspend fun unload(gpuMarker: File? = null) = withContext(dispatcher) {
    closeInternal()
    gpuMarker?.delete()
  }

  private fun closeInternal() {
    try {
      conversation?.close()
    } catch (_: Throwable) {
    }
    try {
      engine?.close()
    } catch (_: Throwable) {
    }
    conversation = null
    engine = null
    backend = null
    modelId = null
  }

  /**
   * Releases the model on module teardown but keeps the dispatcher: a JS
   * reload recreates the Expo module in the same process, and a closed
   * executor would make the next `loadModelAsync` fail with a rejected
   * execution instead of a model error.
   */
  fun shutdown() {
    cancel()
    closeInternal()
  }
}
