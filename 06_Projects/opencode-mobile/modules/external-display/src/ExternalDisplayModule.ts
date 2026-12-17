import { NativeModule, requireNativeModule } from "expo"

declare class ExternalDisplayModule extends NativeModule {
  getExternalDisplaysAsync(): Promise<unknown>
  getCurrentDisplayIdAsync(): Promise<number>
  requestDisplaySwitchAsync(displayId: number): Promise<boolean>
}

export default requireNativeModule<ExternalDisplayModule>("ExternalDisplay")
