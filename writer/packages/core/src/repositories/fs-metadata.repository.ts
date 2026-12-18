import path from 'node:path'
import { METADATA_FILE_NAME, WRITR_META_DIR_NAME } from '../domain/constants'
import {
  createEmptyVaultMetadataState,
  normalizeVaultMetadataState,
  VaultMetadataState
} from '../domain/metadata'
import { MetadataRepository, SaveOptions } from './contracts'
import { getFileStamp, pathExists, readJsonSafe, withFileLock, writeJsonAtomic } from './fs-utils'

export interface FsMetadataRepositoryOptions {
  onWrite?: (targetPath: string) => void
}

export class FsMetadataRepository implements MetadataRepository {
  constructor(private readonly options: FsMetadataRepositoryOptions = {}) {}

  getFilePath(vaultRoot: string): string {
    return path.join(path.resolve(vaultRoot), WRITR_META_DIR_NAME, METADATA_FILE_NAME)
  }

  async exists(vaultRoot: string): Promise<boolean> {
    return pathExists(this.getFilePath(vaultRoot))
  }

  async load(vaultRoot: string): Promise<VaultMetadataState> {
    const filePath = this.getFilePath(vaultRoot)
    const raw = await readJsonSafe<unknown>(filePath)
    if (!raw) {
      return createEmptyVaultMetadataState()
    }
    return normalizeVaultMetadataState(raw)
  }

  async getStamp(vaultRoot: string): Promise<number> {
    return getFileStamp(this.getFilePath(vaultRoot))
  }

  async withLock<T>(vaultRoot: string, fn: () => Promise<T>): Promise<T> {
    return withFileLock(this.getFilePath(vaultRoot), fn)
  }

  async save(
    vaultRoot: string,
    state: VaultMetadataState,
    options?: SaveOptions
  ): Promise<VaultMetadataState> {
    const filePath = this.getFilePath(vaultRoot)
    const normalized = normalizeVaultMetadataState(state)
    this.options.onWrite?.(filePath)
    await writeJsonAtomic(filePath, normalized, options)
    return normalized
  }
}
