import { NativeModule, requireNativeModule } from "expo"

export type ConversationOverlayEvents = {
  onTap: () => void
  onArm: () => void
  onClose: () => void
}

declare class ConversationOverlayModule extends NativeModule<ConversationOverlayEvents> {
  canDrawOverlays(): boolean
  requestPermission(): Promise<boolean>
  start(): Promise<boolean>
  stop(): void
  update(state: string, amplitude: number): void
}

export default requireNativeModule<ConversationOverlayModule>("ConversationOverlay")
