// Connection-directory validation.
//
// A saved absolute directory can outlive the directory itself (for example a
// session started in `/tmp/commander-work`). Sending that path to the v2 server
// produces `LocationNotFoundError`, and the app becomes unusable until the user
// edits stored state by hand. This seam decides whether the saved directory is
// still usable, separates a vanished location from a transient network error,
// and is pure enough to test without React Native.

import { isAbsoluteDirectory } from "./path-utils"

export interface DirectoryResolution {
  directory?: string
  cleared: boolean
}

/** True only when the server explicitly says the requested location is gone. */
export function isLocationNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const status = (error as { status?: unknown }).status
  const message = (error as { message?: unknown }).message
  return status === 404 && typeof message === "string" && /LocationNotFoundError|Location not found/.test(message)
}

/**
 * Validate a saved directory with `probe`.
 *
 * - no directory: nothing to resolve;
 * - relative label: drop it (it was never a server location);
 * - absolute directory that probes successfully: keep it;
 * - explicit LocationNotFoundError: clear it and fall back to the server default;
 * - any other failure: keep it, because offline/auth/server errors must not
 *   erase a valid choice.
 */
export async function resolveUsableDirectory(
  directory: string | undefined,
  probe: (directory: string) => Promise<unknown>,
): Promise<DirectoryResolution> {
  const trimmed = directory?.trim()
  if (!trimmed || !isAbsoluteDirectory(trimmed)) {
    return { directory: undefined, cleared: Boolean(trimmed) }
  }

  try {
    await probe(trimmed)
    return { directory: trimmed, cleared: false }
  } catch (error) {
    if (isLocationNotFoundError(error)) {
      return { directory: undefined, cleared: true }
    }
    return { directory: trimmed, cleared: false }
  }
}
