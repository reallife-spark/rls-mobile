import type { ConversationOverlayEvents } from "./ConversationOverlayModule"

/** Web / unlinked builds have no system overlay; every call is a safe no-op. */
const webModule = {
  canDrawOverlays: () => false,
  requestPermission: async () => false,
  start: async () => false,
  stop: () => undefined,
  update: (_state: string, _amplitude: number) => undefined,
  addListener: (_event: keyof ConversationOverlayEvents, _listener: () => void) => ({
    remove: () => undefined,
  }),
}

export default webModule
