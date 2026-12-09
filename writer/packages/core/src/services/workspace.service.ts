import fs from 'node:fs/promises'
import path from 'node:path'
import { ValidationError } from '../domain/errors'
import { WorkspaceEntry, WorkspaceSummary } from '../domain/workspace'
import { WritrEventBus } from '../events/event-bus'
import { WorkspaceRepository } from '../repositories/contracts'

export class WorkspaceService {
  private cachedCustomVaultPath: string | null | undefined = undefined
  private activeWorkspaceId: string | undefined = undefined
  private savedWorkspaces: WorkspaceEntry[] = []

  constructor(
    private readonly repo: WorkspaceRepository,
    private readonly bus: WritrEventBus = new WritrEventBus(),
    private readonly envOverridePath?: string
  ) {}

  async init(): Promise<string> {
    const config = await this.repo.loadConfig()
    this.cachedCustomVaultPath = config.customVaultPath
    this.activeWorkspaceId = config.activeWorkspaceId
    this.savedWorkspaces = config.workspaces ?? []
    return this.getRootDir()
  }

  getDefaultRootDir(): string {
    return this.repo.getDefaultRootDir()
  }

  getRootDir(): string {
    const envVault = this.envOverridePath ?? process.env.WRITR_VAULT
    if (envVault?.trim()) {
      return path.resolve(envVault.trim())
    }
    if (this.cachedCustomVaultPath) {
      return this.cachedCustomVaultPath
    }
    return this.getDefaultRootDir()
  }

  isCustomVaultSet(): boolean {
    if ((this.envOverridePath ?? process.env.WRITR_VAULT)?.trim()) return true
    return Boolean(this.cachedCustomVaultPath)
  }

  async setVaultDirectory(dirPath: string): Promise<{ success: boolean; path: string }> {
    if (!dirPath || typeof dirPath !== 'string' || !dirPath.trim()) {
      throw new ValidationError('Invalid directory path')
    }
    const resolved = path.resolve(dirPath.trim())
    await fs.mkdir(resolved, { recursive: true })

    this.cachedCustomVaultPath = resolved

    // Register in named workspaces list if not already present
    let entry = this.savedWorkspaces.find((w) => path.resolve(w.path) === resolved)
    if (!entry) {
      const baseName = path.basename(resolved) || 'workspace'
      const uniqueName = this.ensureUniqueName(baseName)
      entry = {
        id: uniqueName.toLowerCase().replace(/[^a-z0-9-_]+/g, '-'),
        name: uniqueName,
        path: resolved
      }
      this.savedWorkspaces = [...this.savedWorkspaces, entry]
    }
    this.activeWorkspaceId = entry.id

    await this.repo.saveConfig({
      customVaultPath: resolved,
      activeWorkspaceId: this.activeWorkspaceId,
      workspaces: this.savedWorkspaces
    })

    this.bus.emit('workspace:switched', { rootDir: resolved })
    return { success: true, path: resolved }
  }

  async resetVaultDirectory(): Promise<{ success: boolean; path: string }> {
    const defaultDir = this.getDefaultRootDir()
    await fs.mkdir(defaultDir, { recursive: true })

    this.cachedCustomVaultPath = null
    this.activeWorkspaceId = 'default'

    await this.repo.saveConfig({
      customVaultPath: null,
      activeWorkspaceId: 'default',
      workspaces: this.savedWorkspaces
    })

    this.bus.emit('workspace:switched', { rootDir: defaultDir })
    return { success: true, path: defaultDir }
  }

  async listWorkspaces(): Promise<WorkspaceSummary[]> {
    await this.ensureInitialized()
    const defaultDir = this.getDefaultRootDir()
    const currentRoot = this.getRootDir()

    const list: WorkspaceSummary[] = [
      {
        id: 'default',
        name: 'default',
        path: defaultDir,
        active: path.resolve(currentRoot) === path.resolve(defaultDir),
        isDefault: true
      }
    ]

    for (const entry of this.savedWorkspaces) {
      const resolved = path.resolve(entry.path)
      if (resolved === path.resolve(defaultDir)) continue
      list.push({
        id: entry.id,
        name: entry.name,
        path: resolved,
        active: path.resolve(currentRoot) === resolved,
        isDefault: false
      })
    }

    // Include env override or unregistered customVaultPath if active
    if (
      this.isCustomVaultSet() &&
      !list.some((w) => path.resolve(w.path) === path.resolve(currentRoot))
    ) {
      list.push({
        id: 'custom',
        name: path.basename(currentRoot) || 'custom',
        path: currentRoot,
        active: true,
        isDefault: false
      })
    }

    return list
  }

  async addWorkspace(name: string, dirPath: string): Promise<WorkspaceSummary> {
    await this.ensureInitialized()
    const trimmedName = name.trim()
    if (!trimmedName) {
      throw new ValidationError('Workspace name cannot be empty')
    }
    const resolved = path.resolve(dirPath.trim())
    await fs.mkdir(resolved, { recursive: true })

    const existing = this.savedWorkspaces.find(
      (w) =>
        w.name.toLowerCase() === trimmedName.toLowerCase() ||
        w.id.toLowerCase() === trimmedName.toLowerCase() ||
        path.resolve(w.path) === resolved
    )
    if (existing) {
      throw new ValidationError(`Workspace "${trimmedName}" or path "${resolved}" already exists`)
    }

    const id = this.ensureUniqueId(trimmedName.toLowerCase().replace(/[^a-z0-9-_]+/g, '-'))
    const entry: WorkspaceEntry = { id, name: trimmedName, path: resolved }
    this.savedWorkspaces = [...this.savedWorkspaces, entry]

    await this.repo.saveConfig({
      customVaultPath: this.cachedCustomVaultPath ?? null,
      activeWorkspaceId: this.activeWorkspaceId,
      workspaces: this.savedWorkspaces
    })

    return {
      id: entry.id,
      name: entry.name,
      path: entry.path,
      active: path.resolve(this.getRootDir()) === resolved,
      isDefault: false
    }
  }

  async switchWorkspace(idOrNameOrPath: string): Promise<WorkspaceSummary> {
    await this.ensureInitialized()
    const needle = idOrNameOrPath.trim().toLowerCase()
    if (!needle) {
      throw new ValidationError('Workspace identifier cannot be empty')
    }

    if (needle === 'default') {
      const res = await this.resetVaultDirectory()
      return {
        id: 'default',
        name: 'default',
        path: res.path,
        active: true,
        isDefault: true
      }
    }

    const match = this.savedWorkspaces.find(
      (w) =>
        w.id.toLowerCase() === needle ||
        w.name.toLowerCase() === needle ||
        path.resolve(w.path).toLowerCase() === path.resolve(idOrNameOrPath).toLowerCase()
    )

    if (match) {
      const res = await this.setVaultDirectory(match.path)
      return {
        id: match.id,
        name: match.name,
        path: res.path,
        active: true,
        isDefault: false
      }
    }

    // If user passed an existing directory path directly, switch to it
    if (path.isAbsolute(idOrNameOrPath) || idOrNameOrPath.startsWith('.')) {
      const resolved = path.resolve(idOrNameOrPath)
      const res = await this.setVaultDirectory(resolved)
      const all = await this.listWorkspaces()
      return all.find((w) => path.resolve(w.path) === path.resolve(res.path))!
    }

    throw new ValidationError(`Workspace not found: ${idOrNameOrPath}`)
  }

  async removeWorkspace(idOrName: string): Promise<boolean> {
    await this.ensureInitialized()
    const needle = idOrName.trim().toLowerCase()
    if (needle === 'default') {
      throw new ValidationError('Cannot remove the default workspace')
    }

    const target = this.savedWorkspaces.find(
      (w) => w.id.toLowerCase() === needle || w.name.toLowerCase() === needle
    )
    if (!target) return false

    this.savedWorkspaces = this.savedWorkspaces.filter((w) => w.id !== target.id)
    if (
      this.cachedCustomVaultPath &&
      path.resolve(this.cachedCustomVaultPath) === path.resolve(target.path)
    ) {
      this.cachedCustomVaultPath = null
      this.activeWorkspaceId = 'default'
    }

    await this.repo.saveConfig({
      customVaultPath: this.cachedCustomVaultPath ?? null,
      activeWorkspaceId: this.activeWorkspaceId,
      workspaces: this.savedWorkspaces
    })

    return true
  }

  private async ensureInitialized(): Promise<void> {
    if (this.cachedCustomVaultPath === undefined) {
      await this.init()
    }
  }

  private ensureUniqueName(base: string): string {
    const existing = new Set(this.savedWorkspaces.map((w) => w.name.toLowerCase()))
    if (!existing.has(base.toLowerCase()) && base.toLowerCase() !== 'default') {
      return base
    }
    let counter = 2
    while (existing.has(`${base}-${counter}`.toLowerCase())) {
      counter++
    }
    return `${base}-${counter}`
  }

  private ensureUniqueId(base: string): string {
    const clean = base || 'workspace'
    const existing = new Set(this.savedWorkspaces.map((w) => w.id.toLowerCase()))
    if (!existing.has(clean) && clean !== 'default') return clean
    let counter = 2
    while (existing.has(`${clean}-${counter}`)) {
      counter++
    }
    return `${clean}-${counter}`
  }
}
