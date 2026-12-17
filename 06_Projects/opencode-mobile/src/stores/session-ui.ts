// Small reactive flag for the "signed out after idle" gate. Kept apart from the
// session module so React can subscribe without importing expo-secure-store.
import { create } from "zustand"

interface SessionUiState {
  locked: boolean
  lock: () => void
  unlock: () => void
}

export const useSessionUi = create<SessionUiState>((set) => ({
  locked: false,
  lock: () => set({ locked: true }),
  unlock: () => set({ locked: false }),
}))
