// Collabora/WOPI helpers for the mobile Desktop workspace. The office stack is
// phone-only behind nginx: WOPI on 8094 and Collabora on 9983. The fixed
// `rls-local` token is the existing no-auth bridge placeholder.

export const WOPI_ACCESS_TOKEN = "rls-local"
export const OFFICE_WOPI_PORT = 8094
/** Collabora reaches the WOPI container by its Docker service alias, bypassing
 *  the phone-only nginx allowlist (container source IPs are not 10.66.0.5). */
export const OFFICE_WOPI_INTERNAL_URL = "http://wopi:8092"

export interface OfficeFile {
  id: string
  label: string
  repo?: string
  path?: string
  isDraft?: boolean
}

export function officeWopiUrlForConnection(baseUrl: string): string | null {
  const raw = baseUrl.trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (!url.hostname) return null
    const protocol = url.protocol === "https:" ? "https:" : "http:"
    return `${protocol}//${url.hostname}:${OFFICE_WOPI_PORT}`
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function extensionOf(name: string): string {
  const i = name.lastIndexOf(".")
  return i >= 0 ? name.slice(i + 1).toLowerCase() : ""
}

export function isDraftOfficeFile(file: OfficeFile): boolean {
  const name = (file.label || file.id).toLowerCase()
  return name.startsWith("draft-") || name.startsWith("draft ") || file.isDraft === true
}

/** Accept the vault-root manifest shape and the legacy flat file list. */
export function manifestFromPayload(payload: unknown): OfficeFile[] {
  if (!isRecord(payload) || !Array.isArray(payload.files)) return []
  const files: OfficeFile[] = []
  for (const entry of payload.files) {
    if (typeof entry === "string") {
      const file = { id: entry, label: entry }
      files.push({ ...file, ...(isDraftOfficeFile(file) ? { isDraft: true } : {}) })
      continue
    }
    if (!isRecord(entry) || typeof entry.id !== "string" || typeof entry.label !== "string") continue
    const file: OfficeFile = {
      id: entry.id,
      label: entry.label,
      ...(typeof entry.repo === "string" ? { repo: entry.repo } : {}),
      ...(typeof entry.path === "string" ? { path: entry.path } : {}),
    }
    if (isDraftOfficeFile(file)) file.isDraft = true
    files.push(file)
  }
  return files
}

export function officeFilesFromPayload(payload: unknown): OfficeFile[] {
  return manifestFromPayload(payload)
}

/** Prefer a Word document, then any office-like document, then the first manifest entry. */
export function resolveOfficeDocument(files: readonly OfficeFile[]): OfficeFile | null {
  if (!files.length) return null
  return files.find((file) => /\.docx?$/i.test(file.label))
    ?? files.find((file) => /\.(odt|rtf|txt|md|xlsx|ods|pptx|odp)$/i.test(file.label))
    ?? files[0]
}

export function resolveOfficeDocumentById(files: readonly OfficeFile[], id: string): OfficeFile | null {
  return files.find((file) => file.id === id) ?? null
}

export function wopiFileUrl(wopiBaseUrl: string, fileID: string): string {
  return `${wopiBaseUrl.replace(/\/+$/, "")}/wopi/files/${encodeURIComponent(fileID)}`
}

export function buildEditorUrl(urlsrc: string, wopiUrl: string, token: string = WOPI_ACCESS_TOKEN): string {
  const url = new URL(urlsrc)
  url.searchParams.set("WOPISrc", wopiUrl)
  url.searchParams.set("access_token", token)
  return url.toString()
}

function decodeXml(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'")
}

function tagAttributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {}
  const attribute = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)')/g
  for (const match of tag.matchAll(attribute)) {
    result[match[1].toLowerCase()] = decodeXml(match[3] ?? match[4] ?? "")
  }
  return result
}

/** Parse Collabora's discovery XML into `ext:name` -> `urlsrc`. */
export function parseDiscoveryActions(xml: string): Map<string, string> {
  const actions = new Map<string, string>()
  for (const match of xml.match(/<action\b[^>]*>/g) || []) {
    const attributes = tagAttributes(match)
    if (attributes.ext && attributes.name && attributes.urlsrc) {
      actions.set(`${attributes.ext}:${attributes.name}`, attributes.urlsrc)
    }
  }
  return actions
}

export function resolveEditorAction(actions: Map<string, string>, ext?: string): string | null {
  const e = (ext || "docx").toLowerCase().replace(/^\./, "")
  return actions.get(`${e}:edit`) ?? actions.get(`${e}:editnew`)
    ?? actions.get("docx:edit") ?? actions.get("docx:editnew") ?? null
}

export function editorActionForFile(actions: Map<string, string>, file: OfficeFile): string | null {
  return resolveEditorAction(actions, extensionOf(file.label || file.id))
}

export function buildEditorUrlForFile(actions: Map<string, string>, wopiBaseUrl: string, file: OfficeFile, token = WOPI_ACCESS_TOKEN): string | null {
  const action = editorActionForFile(actions, file)
  if (!action) return null
  return buildEditorUrl(action, wopiFileUrl(OFFICE_WOPI_INTERNAL_URL, file.id), token)
}

export function draftName(ext: string, now = Date.now()): string {
  const clean = ext.toLowerCase().replace(/[^a-z0-9]/g, "") || "docx"
  const stamp = new Date(now).toISOString().replace(/[:.]/g, "-")
  return `draft-${stamp}.${clean}`
}
