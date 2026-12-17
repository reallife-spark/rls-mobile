import { NativeModule, registerWebModule } from "expo"

class ExternalDisplayModule extends NativeModule {
  async getExternalDisplaysAsync(): Promise<unknown[]> {
    return []
  }

  async getCurrentDisplayIdAsync(): Promise<number> {
    return 0
  }

  async requestDisplaySwitchAsync(_displayId: number): Promise<boolean> {
    return false
  }
}

export default registerWebModule(ExternalDisplayModule, "ExternalDisplay")
