export interface WorkspaceEntry {
  id: string
  name: string
  path: string
}

export interface VaultConfigState {
  customVaultPath: string | null
  activeWorkspaceId?: string
  workspaces?: WorkspaceEntry[]
}

export interface WorkspaceSummary {
  id: string
  name: string
  path: string
  active: boolean
  isDefault: boolean
}
