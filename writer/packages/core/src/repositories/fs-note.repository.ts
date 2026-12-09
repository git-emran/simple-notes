import fs from 'node:fs/promises'
import path from 'node:path'
import {
  fileEncoding,
  IGNORED_DIRECTORY_NAMES,
  SUPPORTED_FILE_EXTENSIONS,
  welcomeNoteFileName
} from '../domain/constants'
import { ValidationError } from '../domain/errors'
import {
  FileNode,
  getFirstLine,
  getTitleFromFileName,
  getTodoStats,
  NoteDocument,
  NoteInfo,
  normalizeSlashPath,
  sanitizeNoteFileName
} from '../domain/note'
import { CreateNoteInput, NoteRepository, SaveNoteInput } from './contracts'
import { atomicWriteTextFile, ensurePathWithinRoot, pathExists } from './fs-utils'

export interface FsNoteRepositoryOptions {
  getRootDir: () => string
  trashHandler?: (targetPath: string) => Promise<void>
  onWrite?: (targetPath: string) => void
}

export class FsNoteRepository implements NoteRepository {
  constructor(private readonly options: FsNoteRepositoryOptions) {}

  getRootDir(): string {
    return path.resolve(this.options.getRootDir())
  }

  private resolveSafe(targetPath: string, opts?: { allowRoot?: boolean }): string {
    return ensurePathWithinRoot(this.getRootDir(), targetPath, opts)
  }

  private async findAvailablePath(
    dir: string,
    formatName: (counter: number) => string
  ): Promise<string> {
    let counter = 0
    let candidate = path.join(dir, formatName(counter))
    while (await pathExists(candidate)) {
      counter += 1
      candidate = path.join(dir, formatName(counter))
    }
    return candidate
  }

  async ensureWelcomeNote(welcomeContent: string): Promise<string | null> {
    const rootDir = this.getRootDir()
    await fs.mkdir(rootDir, { recursive: true })
    const welcomePath = path.join(rootDir, welcomeNoteFileName)
    if (await pathExists(welcomePath)) {
      return null
    }
    await atomicWriteTextFile(welcomePath, welcomeContent)
    this.options.onWrite?.(welcomePath)
    return welcomePath
  }

  async listRootNotes(): Promise<NoteInfo[]> {
    const rootDir = this.getRootDir()
    await fs.mkdir(rootDir, { recursive: true })
    const dirents = await fs.readdir(rootDir, { withFileTypes: true })
    const mdFiles = dirents.filter((d) => d.isFile() && d.name.endsWith('.md')).map((d) => d.name)

    return Promise.all(
      mdFiles.map(async (fileName) => {
        const fileStat = await fs.stat(path.join(rootDir, fileName))
        return {
          title: fileName.replace(/\.md$/, ''),
          lastEditTime: fileStat.mtimeMs
        }
      })
    )
  }

  async getFileTree(): Promise<FileNode[]> {
    const rootDir = this.getRootDir()
    await fs.mkdir(rootDir, { recursive: true })

    const buildTree = async (currentDir: string): Promise<FileNode[]> => {
      const dirents = await fs.readdir(currentDir, { withFileTypes: true })

      const rawNodes = await Promise.all(
        dirents.map(async (dirent): Promise<FileNode | null> => {
          if (dirent.name.startsWith('.')) return null
          const resolved = path.resolve(currentDir, dirent.name)

          if (dirent.isDirectory()) {
            if (IGNORED_DIRECTORY_NAMES.has(dirent.name)) return null
            if (currentDir === rootDir && dirent.name === 'image') return null

            return {
              id: resolved,
              name: dirent.name,
              path: resolved,
              type: 'folder',
              children: await buildTree(resolved),
              isExpanded: false
            }
          }

          if (!dirent.isFile()) return null
          const ext = path.extname(dirent.name).toLowerCase()
          if (!SUPPORTED_FILE_EXTENSIONS.has(ext)) return null

          return {
            id: resolved,
            name: dirent.name,
            path: resolved,
            type: 'file',
            isExpanded: false
          }
        })
      )

      const nodes = rawNodes.filter((n): n is FileNode => n !== null)
      const fileNodes = nodes.filter((n) => n.type === 'file')
      const CHUNK_SIZE = 10

      for (let i = 0; i < fileNodes.length; i += CHUNK_SIZE) {
        const chunk = fileNodes.slice(i, i + CHUNK_SIZE)
        await Promise.all(
          chunk.map(async (node) => {
            try {
              const fileStat = await fs.stat(node.path)
              node.lastEditTime = fileStat.mtimeMs
              node.todoTotal = 0
              node.todoCompleted = 0
            } catch {
              // ignore stat error
            }
          })
        )
      }

      for (let i = 0; i < fileNodes.length; i += CHUNK_SIZE) {
        const chunk = fileNodes.slice(i, i + CHUNK_SIZE)
        await Promise.all(
          chunk.map(async (node) => {
            try {
              const handle = await fs.open(node.path, 'r')
              try {
                const buf = Buffer.alloc(512)
                const { bytesRead } = await handle.read(buf, 0, 512, 0)
                const head = buf.toString('utf8', 0, bytesRead)
                node.firstLine = getFirstLine(head)
              } finally {
                await handle.close()
              }
            } catch {
              // ignore preview read error
            }
          })
        )
      }

      return nodes.sort((a, b) => {
        if (a.type === b.type) return a.name.localeCompare(b.name)
        return a.type === 'folder' ? -1 : 1
      })
    }

    return buildTree(rootDir)
  }

  async readFile(filePath: string): Promise<string | null> {
    const safePath = this.resolveSafe(filePath)
    try {
      return await fs.readFile(safePath, { encoding: fileEncoding })
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') {
        return null
      }
      throw error
    }
  }

  async getNote(filePath: string): Promise<NoteDocument | null> {
    const safePath = this.resolveSafe(filePath)
    let fileStat
    try {
      fileStat = await fs.stat(safePath)
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return null
      throw error
    }
    if (!fileStat.isFile()) return null

    const content = await fs.readFile(safePath, { encoding: fileEncoding })
    const rootDir = this.getRootDir()
    const relativePath = normalizeSlashPath(path.relative(rootDir, safePath))
    const todos = getTodoStats(content)

    return {
      id: safePath,
      title: getTitleFromFileName(path.basename(safePath)),
      path: safePath,
      relativePath,
      content,
      lastEditTime: fileStat.mtimeMs,
      todoTotal: todos.todoTotal,
      todoCompleted: todos.todoCompleted,
      firstLine: getFirstLine(content)
    }
  }

  async saveFile(input: SaveNoteInput): Promise<{ path: string; lastEditTime: number }> {
    const safePath = this.resolveSafe(input.path)
    this.options.onWrite?.(safePath)
    return atomicWriteTextFile(safePath, input.content, {
      expectedMtimeMs: input.expectedMtimeMs
    })
  }

  async createNote(input?: CreateNoteInput): Promise<NoteDocument> {
    const rootDir = this.getRootDir()
    const targetDir = input?.parentDir ? this.resolveSafe(input.parentDir) : rootDir
    await fs.mkdir(targetDir, { recursive: true })

    let filePath = ''
    if (input?.name?.trim()) {
      const sanitized = sanitizeNoteFileName(input.name)
      filePath = this.resolveSafe(path.join(targetDir, sanitized))
      if (await pathExists(filePath)) {
        throw new ValidationError(`Note already exists: ${sanitized}`)
      }
    } else {
      filePath = await this.findAvailablePath(targetDir, (counter) =>
        counter === 0 ? 'Untitled.md' : `Untitled (${counter}).md`
      )
    }

    const content = input?.content ?? ''
    this.options.onWrite?.(filePath)
    const saved = await atomicWriteTextFile(filePath, content)
    const relativePath = normalizeSlashPath(path.relative(rootDir, filePath))
    const todos = getTodoStats(content)

    return {
      id: filePath,
      title: getTitleFromFileName(path.basename(filePath)),
      path: filePath,
      relativePath,
      content,
      lastEditTime: saved.lastEditTime,
      todoTotal: todos.todoTotal,
      todoCompleted: todos.todoCompleted,
      firstLine: getFirstLine(content)
    }
  }

  async createCanvas(parentDir?: string, name?: string): Promise<string> {
    const rootDir = this.getRootDir()
    const targetDir = parentDir ? this.resolveSafe(parentDir) : rootDir
    await fs.mkdir(targetDir, { recursive: true })

    let filePath = ''
    if (name?.trim()) {
      const fileName = name.trim().endsWith('.canvas') ? name.trim() : `${name.trim()}.canvas`
      filePath = this.resolveSafe(path.join(targetDir, fileName))
      if (await pathExists(filePath)) {
        throw new ValidationError(`Canvas already exists: ${fileName}`)
      }
    } else {
      filePath = await this.findAvailablePath(targetDir, (counter) =>
        counter === 0 ? 'Untitled.canvas' : `Untitled (${counter}).canvas`
      )
    }

    const emptyCanvas = { elements: [], appState: { viewBackgroundColor: '#1e1e1e' }, files: {} }
    this.options.onWrite?.(filePath)
    await atomicWriteTextFile(filePath, JSON.stringify(emptyCanvas, null, 2))
    return filePath
  }

  async createDirectory(parentDir?: string, name?: string): Promise<string> {
    const rootDir = this.getRootDir()
    const targetDir = parentDir ? this.resolveSafe(parentDir) : rootDir
    await fs.mkdir(targetDir, { recursive: true })

    let dirPath = ''
    if (name?.trim()) {
      dirPath = this.resolveSafe(path.join(targetDir, name.trim()))
      if (await pathExists(dirPath)) {
        throw new ValidationError(`Directory already exists: ${name.trim()}`)
      }
    } else {
      dirPath = await this.findAvailablePath(targetDir, (counter) =>
        counter === 0 ? 'New Folder' : `New Folder (${counter})`
      )
    }

    await fs.mkdir(dirPath, { recursive: true })
    return dirPath
  }

  async ensureDirectory(dirPath: string): Promise<boolean> {
    try {
      const safeDir = this.resolveSafe(dirPath)
      await fs.mkdir(safeDir, { recursive: true })
      return true
    } catch {
      return false
    }
  }

  async movePath(src: string, dest: string): Promise<boolean> {
    try {
      const safeSrc = this.resolveSafe(src, { allowRoot: false })
      const safeDest = this.resolveSafe(dest, { allowRoot: false })
      if (!(await pathExists(safeSrc))) return false
      if (await pathExists(safeDest)) return false

      await fs.mkdir(path.dirname(safeDest), { recursive: true })
      this.options.onWrite?.(safeSrc)
      this.options.onWrite?.(safeDest)
      await fs.rename(safeSrc, safeDest)
      return true
    } catch {
      return false
    }
  }

  async deletePath(filePath: string, options?: { permanent?: boolean }): Promise<boolean> {
    try {
      const safePath = this.resolveSafe(filePath, { allowRoot: false })
      if (!(await pathExists(safePath))) return false

      this.options.onWrite?.(safePath)
      if (!options?.permanent && this.options.trashHandler) {
        await this.options.trashHandler(safePath)
      } else {
        await fs.rm(safePath, { recursive: true, force: true })
      }
      return true
    } catch {
      return false
    }
  }

  async duplicateNote(filePath: string): Promise<NoteDocument> {
    const safeSrc = this.resolveSafe(filePath)
    const content = await fs.readFile(safeSrc, { encoding: fileEncoding })
    const parsed = path.parse(safeSrc)

    const destPath = await this.findAvailablePath(parsed.dir, (counter) => {
      const suffix = counter === 0 ? '_copy' : `_copy_${counter}`
      return `${parsed.name}${suffix}${parsed.ext}`
    })

    this.options.onWrite?.(destPath)
    const saved = await atomicWriteTextFile(destPath, content)
    const doc = await this.getNote(destPath)
    if (!doc) {
      throw new Error(`Failed to duplicate note to ${destPath}`)
    }
    return { ...doc, lastEditTime: saved.lastEditTime }
  }
}
