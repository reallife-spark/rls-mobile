import type { WorkspaceName } from "../../lib/cockpit/tokens"
import { DesktopLeaf } from "./DesktopLeaf"
import type { StudioRepo } from "../../lib/cockpit/studio"
import { TerminalLeaf } from "./TerminalLeaf"
import { VmLeaf } from "./VmLeaf"

interface WorkspaceLeafProps {
  workspace: Exclude<WorkspaceName, "studio">
  daemonUrl?: string
  repos?: readonly StudioRepo[]
  directory?: string
  repo?: string
  testID?: string
}

/** Center leaves for the two non-Studio workspaces: VM is the daemon noVNC
 *  sandbox, Desktop is the local Collabora editor. */
export function WorkspaceLeaf({ workspace, daemonUrl, repos = [], directory, testID }: WorkspaceLeafProps) {
  if (workspace === "vm") {
    return <VmLeaf testID={testID ?? "workspace-leaf"} />
  }
  if (workspace === "terminal") {
    return <TerminalLeaf daemonUrl={daemonUrl} repos={repos} directory={directory} testID={testID ?? "workspace-leaf"} />
  }
  return <DesktopLeaf testID={testID ?? "workspace-leaf"} />
}
