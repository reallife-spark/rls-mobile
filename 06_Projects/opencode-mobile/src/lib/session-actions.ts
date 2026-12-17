/** Minimal structural client shape for capability checks (no RN imports). */
export interface ForkCapableClient {
  session?: { fork?: unknown }
}

export type ServerApiKind = "v1" | "v2" | undefined

export interface TodoItem {
  content: string
  status: string
  priority?: string
}

export interface TodoSummary {
  total: number
  completed: number
  inProgress: number
  pending: number
  cancelled: number
  done: boolean
}

/** The SDK and the built client must both expose fork before the action shows. */
export function forkAvailable(client: ForkCapableClient | null | undefined): boolean {
  return !!client && typeof client.session?.fork === "function"
}

/** A server without the fork route answers one of these on first use. */
export function forkUnsupportedStatus(status: number | undefined): boolean {
  return status === 404 || status === 405 || status === 501
}

/**
 * v2.3.2 has no todo endpoint (verified against /openapi.json); the v1
 * /session/{id}/todo list is the only stable server source. Tool-card todos
 * remain the fallback everywhere else — never derive a separate todo state
 * from tool parts.
 */
export function todoSummaryAvailable(api: ServerApiKind): boolean {
  return api === "v1"
}

export function todoSummary(todos: readonly TodoItem[]): TodoSummary {
  const count = (status: string) => todos.filter((todo) => todo.status === status).length
  const completed = count("completed")
  return {
    total: todos.length,
    completed,
    inProgress: count("in_progress"),
    pending: count("pending"),
    cancelled: count("cancelled"),
    done: todos.length > 0 && completed + count("cancelled") === todos.length,
  }
}

/** Tolerate both a bare v1 array and a wrapped v2-style payload. */
export function normalizeTodoList(payload: unknown): TodoItem[] {
  const source = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : []
  return source.filter((item): item is TodoItem => {
    if (!item || typeof item !== "object") return false
    const record = item as Record<string, unknown>
    return typeof record.content === "string" && typeof record.status === "string"
  }).map((item) => ({
    content: item.content,
    status: item.status,
    ...(typeof item.priority === "string" ? { priority: item.priority } : {}),
  }))
}
