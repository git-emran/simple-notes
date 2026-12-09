import path from 'node:path'
import { VAULT_CONFIG_FILE_NAME } from '../domain/constants'
import { VaultConfigState } from '../domain/workspace'
import { WorkspaceRepository } from './contracts'
import {
  pathExists,
  readJsonSafe,
  resolveAppConfigDir,
  resolveDefaultVaultRootDir,
  writeJsonAtomic
} from './fs-utils'

export interface FsWorkspaceRepositoryOptions {
  configDir?: string
  defaultRootDir?: string
}

export class FsWorkspaceRepository implements WorkspaceRepository {
  private readonly configDir: string
  private readonly defaultRootDir: string

  constructor(options: FsWorkspaceRepositoryOptions = {}) {
    this.configDir = resolveAppConfigDir(options.configDir)
    this.defaultRootDir = options.defaultRootDir
      ? path.resolve(options.defaultRootDir)
      : resolveDefaultVaultRootDir()
  }

  getConfigFilePath(): string {
    return path.join(this.configDir, VAULT_CONFIG_FILE_NAME)
  }

  getDefaultRootDir(): string {
    return this.defaultRootDir
  }

  async loadConfig(): Promise<VaultConfigState> {
    const configPath = this.getConfigFilePath()
    if (!(await pathExists(configPath))) {
      return { customVaultPath: null }
    }

    const raw = await readJsonSafe<Partial<VaultConfigState>>(configPath)
    if (!raw || typeof raw !== 'object') {
      return { customVaultPath: null }
    }

    let customVaultPath: string | null = null
    if (typeof raw.customVaultPath === 'string' && raw.customVaultPath.trim()) {
      const resolved = path.resolve(raw.customVaultPath.trim())
      if (await pathExists(resolved)) {
        customVaultPath = resolved
      }
    }

    const workspaces = Array.isArray(raw.workspaces)
      ? raw.workspaces.filter(
          (w): w is NonNullable<VaultConfigState['workspaces']>[number] =>
            Boolean(w && typeof w.id === 'string' && typeof w.name === 'string' && typeof w.path === 'string')
        )
      : undefined

    const activeWorkspaceId =
      typeof raw.activeWorkspaceId === 'string' ? raw.activeWorkspaceId : undefined

    return {
      customVaultPath,
      ...(workspaces ? { workspaces } : {}),
      ...(activeWorkspaceId ? { activeWorkspaceId } : {})
    }
  }

  async saveConfig(config: VaultConfigState): Promise<VaultConfigState> {
    const normalized: VaultConfigState = {
      customVaultPath: config.customVaultPath ? path.resolve(config.customVaultPath) : null,
      ...(config.activeWorkspaceId ? { activeWorkspaceId: config.activeWorkspaceId } : {}),
      ...(config.workspaces ? { workspaces: config.workspaces } : {})
    }
    await writeJsonAtomic(this.getConfigFilePath(), normalized)
    return normalized
  }
}
