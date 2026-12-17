// Public entry point for the floating conversation bubble. The Android module
// draws a draggable system overlay; web and unlinked builds fall back to
// src/ConversationOverlayModule.web.ts and every call becomes a no-op.
import ConversationOverlayModule from "./src/ConversationOverlayModule"

export type ConversationOverlayState = "idle" | "listening" | "thinking" | "speaking" | "paused" | "armed"

export function canDrawOverlays(): boolean {
  try {
    return ConversationOverlayModule.canDrawOverlays()
  } catch {
    return false
  }
}

export async function requestOverlayPermission(): Promise<boolean> {
  try {
    return await ConversationOverlayModule.requestPermission()
  } catch {
    return false
  }
}

export async function startConversationOverlay(): Promise<boolean> {
  try {
    return await ConversationOverlayModule.start()
  } catch {
    return false
  }
}

export function stopConversationOverlay(): void {
  try {
    ConversationOverlayModule.stop()
  } catch {
    // Nothing to stop when the native module is absent.
  }
}

export function updateConversationOverlay(state: ConversationOverlayState, amplitude: number): void {
  try {
    ConversationOverlayModule.update(state, Math.max(0, Math.min(1, amplitude)))
  } catch {
    // The bubble is optional; a missing module must never break the loop.
  }
}

export function onOverlayTap(listener: () => void): () => void {
  try {
    const subscription = ConversationOverlayModule.addListener("onTap", listener)
    return () => subscription.remove()
  } catch {
    return () => undefined
  }
}

export function onOverlayArm(listener: () => void): () => void {
  try {
    const subscription = ConversationOverlayModule.addListener("onArm", listener)
    return () => subscription.remove()
  } catch {
    return () => undefined
  }
}

export function onOverlayClose(listener: () => void): () => void {
  try {
    const subscription = ConversationOverlayModule.addListener("onClose", listener)
    return () => subscription.remove()
  } catch {
    return () => undefined
  }
}
