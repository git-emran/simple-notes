import { FileNode, NoteDocument, NoteInfo } from '../domain/note'
import { KanbanState } from '../domain/board'
import { VaultMetadataState } from '../domain/metadata'
import { VaultConfigState } from '../domain/workspace'

export interface SaveNoteInput {
  path: string
  content: string
  expectedMtimeMs?: number
}

export interface CreateNoteInput {
  parentDir?: string
  name?: string
  content?: string
}

export interface NoteRepository {
  getRootDir(): string
  listRootNotes(): Promise<NoteInfo[]>
  getFileTree(): Promise<FileNode[]>
  getNote(filePath: string): Promise<NoteDocument | null>
  readFile(filePath: string): Promise<string | null>
  saveFile(input: SaveNoteInput): Promise<{ path: string; lastEditTime: number }>
  createNote(input?: CreateNoteInput): Promise<NoteDocument>
  createCanvas(parentDir?: string, name?: string): Promise<string>
  createDirectory(parentDir?: string, name?: string): Promise<string>
  ensureDirectory(dirPath: string): Promise<boolean>
  movePath(src: string, dest: string): Promise<boolean>
  deletePath(filePath: string, options?: { permanent?: boolean }): Promise<boolean>
  duplicateNote(filePath: string): Promise<NoteDocument>
  ensureWelcomeNote(welcomeContent: string): Promise<string | null>
}

export interface SaveOptions {
  /** Reject with ConflictError when the stored document changed since this stamp (see getStamp). */
  expectedMtimeMs?: number
}

export interface BoardRepository {
  load(vaultRoot: string): Promise<KanbanState>
  save(vaultRoot: string, state: KanbanState, options?: SaveOptions): Promise<KanbanState>
  exists(vaultRoot: string): Promise<boolean>
  /** Concurrency stamp of the stored document (0 when absent). Read it *before* load(). */
  getStamp?(vaultRoot: string): Promise<number>
  /** Serialize a read-modify-write transaction across processes when supported. */
  withLock?<T>(vaultRoot: string, fn: () => Promise<T>): Promise<T>
}

export interface MetadataRepository {
  load(vaultRoot: string): Promise<VaultMetadataState>
  save(vaultRoot: string, state: VaultMetadataState, options?: SaveOptions): Promise<VaultMetadataState>
  exists(vaultRoot: string): Promise<boolean>
  /** Concurrency stamp of the stored document (0 when absent). Read it *before* load(). */
  getStamp?(vaultRoot: string): Promise<number>
  /** Serialize a read-modify-write transaction across processes when supported. */
  withLock?<T>(vaultRoot: string, fn: () => Promise<T>): Promise<T>
}

export interface WorkspaceRepository {
  getDefaultRootDir(): string
  loadConfig(): Promise<VaultConfigState>
  saveConfig(config: VaultConfigState): Promise<VaultConfigState>
}
