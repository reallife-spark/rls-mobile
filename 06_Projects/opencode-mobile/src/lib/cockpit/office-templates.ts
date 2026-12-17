import type { OfficeFile } from "./office"

export type OfficeDocType = "docx" | "odt" | "xlsx" | "ods" | "pptx" | "odp" | "rtf" | "txt" | "md"

export interface OfficeTemplate {
  id: string
  label: string
  ext: OfficeDocType
  description: string
}

export const OFFICE_TYPE_LABELS: Record<OfficeDocType, string> = {
  docx: "Word document",
  odt: "OpenDocument text",
  xlsx: "Excel spreadsheet",
  ods: "OpenDocument spreadsheet",
  pptx: "PowerPoint presentation",
  odp: "OpenDocument presentation",
  rtf: "Rich text",
  txt: "Plain text",
  md: "Markdown",
}

const DEFAULT_TYPES: OfficeDocType[] = ["docx", "odt", "xlsx", "pptx", "ods", "odp", "rtf", "txt", "md"]

export function extensionOf(name: string): string {
  const i = name.lastIndexOf(".")
  return i >= 0 ? name.slice(i + 1).toLowerCase() : ""
}

export function officeTypeForFile(file: OfficeFile): OfficeDocType | null {
  const ext = extensionOf(file.label || file.id)
  return (DEFAULT_TYPES as string[]).includes(ext) ? ext as OfficeDocType : null
}

export function fileTypeTemplates(types: readonly OfficeDocType[]): OfficeTemplate[] {
  return types.map((ext) => ({
    id: `new-${ext}`,
    label: OFFICE_TYPE_LABELS[ext],
    ext,
    description: `Open a .${ext} document`,
  }))
}

export function supportedOfficeTypes(actions: Map<string, string>): OfficeDocType[] {
  const out: OfficeDocType[] = []
  for (const ext of DEFAULT_TYPES) {
    if (actions.has(`${ext}:edit`) || actions.has(`${ext}:editnew`) || ext === "md" || ext === "txt") out.push(ext)
  }
  return out.length ? out : ["docx"]
}

export function templatesForTypes(types: readonly OfficeDocType[]): OfficeTemplate[] {
  return fileTypeTemplates(types)
}

export function isDraftOfficeFile(file: OfficeFile): boolean {
  const name = (file.label || file.id).toLowerCase()
  return name.startsWith("draft-") || name.startsWith("draft ")
}
