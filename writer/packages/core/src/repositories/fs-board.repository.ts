import path from 'node:path'
import { createDefaultKanbanState, KanbanState, normalizeKanbanState } from '../domain/board'
import { KANBAN_FILE_NAME, WRITR_META_DIR_NAME } from '../domain/constants'
import { BoardRepository, SaveOptions } from './contracts'
import { getFileStamp, pathExists, readJsonSafe, withFileLock, writeJsonAtomic } from './fs-utils'

export interface FsBoardRepositoryOptions {
  onWrite?: (targetPath: string) => void
}

export class FsBoardRepository implements BoardRepository {
  constructor(private readonly options: FsBoardRepositoryOptions = {}) {}

  getFilePath(vaultRoot: string): string {
    return path.join(path.resolve(vaultRoot), WRITR_META_DIR_NAME, KANBAN_FILE_NAME)
  }

  async exists(vaultRoot: string): Promise<boolean> {
    return pathExists(this.getFilePath(vaultRoot))
  }

  async load(vaultRoot: string): Promise<KanbanState> {
    const filePath = this.getFilePath(vaultRoot)
    const raw = await readJsonSafe<unknown>(filePath)
    if (!raw) {
      return createDefaultKanbanState()
    }
    return normalizeKanbanState(raw)
  }

  async getStamp(vaultRoot: string): Promise<number> {
    return getFileStamp(this.getFilePath(vaultRoot))
  }

  async withLock<T>(vaultRoot: string, fn: () => Promise<T>): Promise<T> {
    return withFileLock(this.getFilePath(vaultRoot), fn)
  }

  async save(vaultRoot: string, state: KanbanState, options?: SaveOptions): Promise<KanbanState> {
    const filePath = this.getFilePath(vaultRoot)
    const normalized = normalizeKanbanState(state)
    this.options.onWrite?.(filePath)
    await writeJsonAtomic(filePath, normalized, options)
    return normalized
  }
}
