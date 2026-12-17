import {
  decideStudioExternalChange,
  diffStudioText,
  type StudioBinding,
  type StudioChangeDecision,
  type StudioDiff,
  type StudioFile,
  type StudioPreviewKind,
} from "../../lib/cockpit/studio"
import type { WorkspaceName } from "../../lib/cockpit/tokens"
import type { CockpitLayout } from "./cockpit-layout"

export type StudioStatus = "live" | "offline" | "unsupported" | "loading"
export type StudioBanner = "none" | "conflict" | "diff"

export interface StudioPendingDiff {
  before: string
  after: string
  version: string
  diff: StudioDiff
}

export interface StudioExternalSnapshot { before: string; version: string }

export function studioAgentDiff(
  binding: StudioBinding,
  disk: StudioFile,
  pending: StudioPendingDiff | null,
  external: StudioExternalSnapshot | null,
): StudioPendingDiff | null {
  if (binding.dirty) return null
  const before = pending?.before ?? (external?.version === disk.version ? external.before : binding.content)
  if (before === disk.content) return null
  return { before, after: disk.content, version: disk.version, diff: diffStudioText(before, disk.content) }
}

export function studioPaneDescriptor(layout: CockpitLayout, workspace: WorkspaceName, bound: boolean) {
  const visible = workspace === "studio" && (layout.mode === "three-pane" || layout.activePane === "workspace")
  return { mounted: bound || visible, visible }
}

export interface StudioViewInput {
  capability: boolean
  binding: StudioBinding | null
  conflict: StudioFile | null
  pendingDiff: StudioPendingDiff | null
  preview: StudioPreviewKind
  saving: boolean
}

export interface StudioViewDescriptor {
  status: StudioStatus
  banner: StudioBanner
  preview: StudioPreviewKind
  canSave: boolean
  canReload: boolean
  canKeepLocal: boolean
  canAccept: boolean
  canRevert: boolean
  diffSummary: string
}

export function studioViewDescriptor(input: StudioViewInput): StudioViewDescriptor {
  const { capability, binding, conflict, pendingDiff, preview, saving } = input
  const status = !capability ? "offline" : preview === "unsupported" ? "unsupported" : binding === null ? "loading" : "live"
  const banner = conflict !== null ? "conflict" : pendingDiff !== null ? "diff" : "none"
  const canApplyDiff = status === "live" && pendingDiff !== null && binding !== null && !binding.dirty
  return {
    status,
    banner,
    preview,
    canSave: status === "live" && binding !== null && binding.dirty && !saving,
    canReload: conflict !== null,
    canKeepLocal: conflict !== null,
    canAccept: canApplyDiff,
    canRevert: canApplyDiff,
    diffSummary: banner === "diff" ? pendingDiff?.diff.summary ?? "" : "",
  }
}

export function studioWatcherDecision(binding: StudioBinding, conflict: StudioFile | null, disk: StudioFile): StudioChangeDecision {
  // A background refresh may update the disk side, but cannot resolve a conflict.
  if (conflict) return disk.version === conflict.version ? "ignore" : "conflict"
  // A hash match is an echo even when the draft text differs from disk.
  if (binding.dirty && binding.version === disk.version) return "ignore"
  return decideStudioExternalChange(binding, disk, disk)
}

export function studioInitialReadDecision(binding: StudioBinding, disk: StudioFile): "adopt" | "resume-save" | "conflict" {
  if (!binding.dirty) return "adopt"
  return binding.version === disk.version ? "resume-save" : "conflict"
}
