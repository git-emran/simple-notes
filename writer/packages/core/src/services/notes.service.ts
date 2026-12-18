import path from 'node:path'
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors'
import {
  isValidNoteStatus,
  NoteStatus,
  remapVaultMetadataKeys,
  toVaultRelativeKey,
  VaultMetadataState
} from '../domain/metadata'
import {
  FileNode,
  flattenFileNodes,
  getTitleFromFileName,
  NoteDocument,
  NoteInfo,
  normalizeSlashPath,
  toLocalDateFileName
} from '../domain/note'
import { WritrEventBus } from '../events/event-bus'
import { CreateNoteInput, MetadataRepository, NoteRepository, SaveNoteInput } from '../repositories/contracts'
import { retryBackoff, runExclusive } from '../concurrency'

const MAX_TRANSACTION_ATTEMPTS = 8

export class NotesService {
  constructor(
    private readonly noteRepo: NoteRepository,
    private readonly metadataRepo: MetadataRepository,
    private readonly bus: WritrEventBus = new WritrEventBus()
  ) {}

  getRootDir(): string {
    return this.noteRepo.getRootDir()
  }

  /**
   * Guarded read-modify-write of the shared metadata document. Holds the repository file lock across
   * read, transform, and write when available, and retries with backoff on external ConflictError.
   */
  private async updateMetadata(
    rootDir: string,
    update: (meta: VaultMetadataState) => VaultMetadataState
  ): Promise<VaultMetadataState> {
    const run = async (): Promise<VaultMetadataState> => {
      for (let attempt = 1; ; attempt++) {
        const stamp = await this.metadataRepo.getStamp?.(rootDir)
        const meta = await this.metadataRepo.load(rootDir)
        const next = update(meta)
        try {
          return await this.metadataRepo.save(
            rootDir,
            next,
            stamp === undefined ? undefined : { expectedMtimeMs: stamp }
          )
        } catch (error) {
          if (error instanceof ConflictError && attempt < MAX_TRANSACTION_ATTEMPTS) {
            await retryBackoff(attempt)
            continue
          }
          throw error
        }
      }
    }
    return runExclusive(`metadata:${rootDir}`, () =>
      this.metadataRepo.withLock ? this.metadataRepo.withLock(rootDir, run) : run()
    )
  }

  async listRootNotes(): Promise<NoteInfo[]> {
    return this.noteRepo.listRootNotes()
  }

  async getFileTree(): Promise<FileNode[]> {
    return this.noteRepo.getFileTree()
  }

  async listAllNotes(): Promise<NoteDocument[]> {
    const tree = await this.noteRepo.getFileTree()
    const files = flattenFileNodes(tree)
    const rootDir = this.getRootDir()

    return Promise.all(
      files.map(async (node) => {
        const doc = await this.noteRepo.getNote(node.path)
        if (doc) return doc
        return {
          id: node.path,
          title: getTitleFromFileName(node.name),
          path: node.path,
          relativePath: normalizeSlashPath(path.relative(rootDir, node.path)),
          content: '',
          lastEditTime: node.lastEditTime ?? 0,
          todoTotal: node.todoTotal ?? 0,
          todoCompleted: node.todoCompleted ?? 0,
          firstLine: node.firstLine
        }
      })
    )
  }

  async resolveNotePath(idOrPath: string): Promise<string> {
    const query = idOrPath.trim()
    if (!query) {
      throw new ValidationError('Note identifier cannot be empty')
    }

    const rootDir = this.getRootDir()
    const candidateDirect = path.isAbsolute(query) ? query : path.join(rootDir, query)

    const directContent = await this.noteRepo.readFile(candidateDirect).catch(() => null)
    if (directContent !== null) {
      return path.resolve(candidateDirect)
    }

    if (!/\.[a-z0-9]+$/i.test(query)) {
      const withMd = `${candidateDirect}.md`
      const mdContent = await this.noteRepo.readFile(withMd).catch(() => null)
      if (mdContent !== null) {
        return path.resolve(withMd)
      }
    }

    const tree = await this.noteRepo.getFileTree()
    const files = flattenFileNodes(tree)
    const normalizedQuery = normalizeSlashPath(query).toLowerCase()

    const matches = files.filter((node) => {
      const rel = normalizeSlashPath(path.relative(rootDir, node.path)).toLowerCase()
      const name = node.name.toLowerCase()
      const title = getTitleFromFileName(node.name).toLowerCase()
      return (
        rel === normalizedQuery ||
        rel === `${normalizedQuery}.md` ||
        name === normalizedQuery ||
        title === normalizedQuery
      )
    })

    if (matches.length === 1) {
      return matches[0].path
    }
    if (matches.length > 1) {
      const paths = matches.map((m) => normalizeSlashPath(path.relative(rootDir, m.path))).join(', ')
      throw new ValidationError(`Ambiguous note "${idOrPath}". Matching paths: ${paths}`)
    }

    throw new NotFoundError(`Note "${idOrPath}"`)
  }

  async getNote(idOrPath: string): Promise<NoteDocument> {
    const resolved = await this.resolveNotePath(idOrPath)
    const doc = await this.noteRepo.getNote(resolved)
    if (!doc) {
      throw new NotFoundError(`Note "${idOrPath}"`)
    }
    return doc
  }

  async readFile(filePath: string): Promise<string | null> {
    return this.noteRepo.readFile(filePath)
  }

  async saveNote(input: SaveNoteInput): Promise<{ path: string; lastEditTime: number }> {
    const saved = await this.noteRepo.saveFile(input)
    this.bus.emit('note:saved', saved)
    return saved
  }

  async createNote(input?: CreateNoteInput): Promise<NoteDocument> {
    const created = await this.noteRepo.createNote(input)
    this.bus.emit('note:created', { path: created.path })
    return created
  }

  async createDailyNote(date: Date = new Date()): Promise<NoteDocument> {
    const rootDir = this.getRootDir()
    const dailyDir = path.join(rootDir, 'Daily-Note')
    await this.noteRepo.ensureDirectory(dailyDir)

    const fileName = toLocalDateFileName(date)
    const targetPath = path.join(dailyDir, fileName)
    const existing = await this.noteRepo.getNote(targetPath)
    if (existing) {
      return existing
    }

    const created = await this.noteRepo.createNote({
      parentDir: dailyDir,
      name: fileName,
      content: ''
    })
    this.bus.emit('note:created', { path: created.path })
    return created
  }

  async createCanvas(parentDir?: string, name?: string): Promise<string> {
    return this.noteRepo.createCanvas(parentDir, name)
  }

  async createDirectory(parentDir?: string, name?: string): Promise<string> {
    return this.noteRepo.createDirectory(parentDir, name)
  }

  async ensureDirectory(dirPath: string): Promise<boolean> {
    return this.noteRepo.ensureDirectory(dirPath)
  }

  async duplicateNote(idOrPath: string): Promise<NoteDocument> {
    const resolved = await this.resolveNotePath(idOrPath)
    const doc = await this.noteRepo.duplicateNote(resolved)
    this.bus.emit('note:created', { path: doc.path })
    return doc
  }

  async movePath(src: string, dest: string): Promise<boolean> {
    const rootDir = this.getRootDir()
    const resolvedSrc = path.isAbsolute(src) ? path.resolve(src) : path.resolve(rootDir, src)
    const resolvedDest = path.isAbsolute(dest) ? path.resolve(dest) : path.resolve(rootDir, dest)

    const ok = await this.noteRepo.movePath(resolvedSrc, resolvedDest)
    if (!ok) return false

    const srcKey = toVaultRelativeKey(rootDir, resolvedSrc)
    const destKey = toVaultRelativeKey(rootDir, resolvedDest)
    await this.updateMetadata(rootDir, (meta) => remapVaultMetadataKeys(meta, srcKey, destKey))

    this.bus.emit('note:moved', { src: resolvedSrc, dest: resolvedDest })
    this.bus.emit('metadata:updated', { vaultRoot: rootDir })
    return true
  }

  async deletePath(idOrPath: string, options?: { permanent?: boolean }): Promise<boolean> {
    const rootDir = this.getRootDir()
    let targetPath: string

    if (path.isAbsolute(idOrPath)) {
      targetPath = path.resolve(idOrPath)
    } else {
      const candidate = path.resolve(rootDir, idOrPath)
      const content = await this.noteRepo.readFile(candidate).catch(() => null)
      targetPath = content !== null ? candidate : await this.resolveNotePath(idOrPath)
    }

    const ok = await this.noteRepo.deletePath(targetPath, options)
    if (!ok) return false

    // Clean metadata entries matching deleted path or folder
    const key = normalizeSlashPath(toVaultRelativeKey(rootDir, targetPath))
    await this.updateMetadata(rootDir, (meta) => ({
      version: 1,
      statuses: Object.fromEntries(
        Object.entries(meta.statuses).filter(([k]) => k !== key && !k.startsWith(`${key}/`))
      ),
      tags: Object.fromEntries(
        Object.entries(meta.tags).filter(([k]) => k !== key && !k.startsWith(`${key}/`))
      ),
      pinned: meta.pinned.filter((k) => k !== key && !k.startsWith(`${key}/`))
    }))

    this.bus.emit('note:deleted', { path: targetPath })
    this.bus.emit('metadata:updated', { vaultRoot: rootDir })
    return true
  }

  async getMetadata(): Promise<VaultMetadataState> {
    return this.metadataRepo.load(this.getRootDir())
  }

  async setNoteStatus(idOrPath: string, status: NoteStatus | null | ''): Promise<VaultMetadataState> {
    const notePath = await this.resolveNotePath(idOrPath)
    const rootDir = this.getRootDir()
    const key = toVaultRelativeKey(rootDir, notePath)
    if (status && !isValidNoteStatus(status)) {
      throw new ValidationError(`Invalid note status: ${status}`)
    }

    const saved = await this.updateMetadata(rootDir, (meta) => {
      const nextStatuses = { ...meta.statuses }
      if (!status) delete nextStatuses[key]
      else nextStatuses[key] = status
      return { ...meta, statuses: nextStatuses }
    })
    this.bus.emit('metadata:updated', { vaultRoot: rootDir })
    return saved
  }

  async setNoteTag(idOrPath: string, tag: string | null): Promise<VaultMetadataState> {
    const notePath = await this.resolveNotePath(idOrPath)
    const rootDir = this.getRootDir()
    const key = toVaultRelativeKey(rootDir, notePath)

    const saved = await this.updateMetadata(rootDir, (meta) => {
      const nextTags = { ...meta.tags }
      if (!tag || !tag.trim()) delete nextTags[key]
      else nextTags[key] = tag.trim()
      return { ...meta, tags: nextTags }
    })
    this.bus.emit('metadata:updated', { vaultRoot: rootDir })
    return saved
  }

  async toggleNotePin(idOrPath: string, pinned?: boolean): Promise<VaultMetadataState> {
    const notePath = await this.resolveNotePath(idOrPath)
    const rootDir = this.getRootDir()
    const key = toVaultRelativeKey(rootDir, notePath)

    const saved = await this.updateMetadata(rootDir, (meta) => {
      const shouldPin = pinned ?? !meta.pinned.includes(key)
      const nextPinned = shouldPin
        ? Array.from(new Set([...meta.pinned, key]))
        : meta.pinned.filter((k) => k !== key)
      return { ...meta, pinned: nextPinned }
    })
    this.bus.emit('metadata:updated', { vaultRoot: rootDir })
    return saved
  }

  async importLegacyMetadata(legacy: {
    statuses?: Record<string, NoteStatus>
    tags?: Record<string, string>
    pinned?: string[]
  }): Promise<{ migrated: boolean; state: VaultMetadataState }> {
    const rootDir = this.getRootDir()
    const run = async (): Promise<{ migrated: boolean; state: VaultMetadataState }> => {
      if (await this.metadataRepo.exists(rootDir)) {
        return { migrated: false, state: await this.metadataRepo.load(rootDir) }
      }

      const statuses: Record<string, NoteStatus> = {}
      for (const [rawPath, status] of Object.entries(legacy.statuses ?? {})) {
        if (isValidNoteStatus(status)) {
          statuses[toVaultRelativeKey(rootDir, rawPath)] = status
        }
      }

      const tags: Record<string, string> = {}
      for (const [rawPath, tag] of Object.entries(legacy.tags ?? {})) {
        if (typeof tag === 'string' && tag.trim()) {
          tags[toVaultRelativeKey(rootDir, rawPath)] = tag.trim()
        }
      }

      const pinned = Array.from(
        new Set((legacy.pinned ?? []).filter(Boolean).map((p) => toVaultRelativeKey(rootDir, p)))
      )

      const state = await this.metadataRepo.save(rootDir, {
        version: 1,
        statuses,
        tags,
        pinned
      })
      return { migrated: true, state }
    }
    return runExclusive(`metadata:${rootDir}`, () =>
      this.metadataRepo.withLock ? this.metadataRepo.withLock(rootDir, run) : run()
    )
  }
}
