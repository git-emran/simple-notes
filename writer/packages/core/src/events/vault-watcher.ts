import fs from 'node:fs'
import path from 'node:path'
import { KANBAN_FILE_NAME, METADATA_FILE_NAME, WRITR_META_DIR_NAME } from '../domain/constants'
import { ExternalChangeKind, WritrEventBus } from './event-bus'

const RECENT_WRITE_TTL_MS = 800
const DEFAULT_DEBOUNCE_MS = 150

export class VaultWatcher {
  private watchers: fs.FSWatcher[] = []
  private watchedRoot: string | null = null
  private recentWrites = new Map<string, number>()
  private pendingTimers = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(
    private readonly bus: WritrEventBus,
    private readonly debounceMs: number = DEFAULT_DEBOUNCE_MS
  ) {}

  markInternalWrite(targetPath: string): void {
    const resolved = path.resolve(targetPath)
    this.recentWrites.set(resolved, Date.now())
  }

  private isInternalWrite(targetPath: string): boolean {
    const resolved = path.resolve(targetPath)
    const ts = this.recentWrites.get(resolved)
    if (!ts) return false
    if (Date.now() - ts <= RECENT_WRITE_TTL_MS) return true
    this.recentWrites.delete(resolved)
    return false
  }

  private classifyChange(fullPath: string): ExternalChangeKind {
    const base = path.basename(fullPath)
    const parent = path.basename(path.dirname(fullPath))
    if (parent === WRITR_META_DIR_NAME) {
      if (base === KANBAN_FILE_NAME) return 'board'
      if (base === METADATA_FILE_NAME) return 'metadata'
    }
    if (/\.(md|markdown|txt|canvas)$/i.test(base)) return 'note'
    return 'other'
  }

  private scheduleEmit(eventType: 'rename' | 'change', fullPath: string): void {
    if (fullPath.endsWith('.tmp') || fullPath.endsWith('.lock')) return
    if (this.isInternalWrite(fullPath)) return

    const resolved = path.resolve(fullPath)
    const existing = this.pendingTimers.get(resolved)
    if (existing) clearTimeout(existing)

    const timer = setTimeout(() => {
      this.pendingTimers.delete(resolved)
      const kind = this.classifyChange(resolved)
      this.bus.emit('external:change', { eventType, path: resolved, kind })
    }, this.debounceMs)

    this.pendingTimers.set(resolved, timer)
  }

  start(rootDir: string): void {
    const resolvedRoot = path.resolve(rootDir)
    if (this.watchedRoot === resolvedRoot && this.watchers.length > 0) return
    this.stop()

    if (!fs.existsSync(resolvedRoot)) return
    this.watchedRoot = resolvedRoot

    const watchRecursive = (dir: string): void => {
      try {
        const watcher = fs.watch(dir, { recursive: true }, (eventType, filename) => {
          if (!filename) return
          const target = path.resolve(dir, filename.toString())
          this.scheduleEmit(eventType === 'rename' ? 'rename' : 'change', target)
        })
        watcher.on('error', () => {
          // Ignore transient watcher errors (e.g., deleted directory)
        })
        this.watchers.push(watcher)
      } catch {
        // Fallback for platforms without recursive fs.watch (e.g., older Linux)
        this.watchDirectoryTreeNonRecursive(dir)
      }
    }

    watchRecursive(resolvedRoot)
  }

  private watchDirectoryTreeNonRecursive(dir: string): void {
    const attach = (currentDir: string) => {
      try {
        const watcher = fs.watch(currentDir, (eventType, filename) => {
          if (!filename) return
          const target = path.resolve(currentDir, filename.toString())
          this.scheduleEmit(eventType === 'rename' ? 'rename' : 'change', target)
        })
        watcher.on('error', () => {
          // ignore
        })
        this.watchers.push(watcher)

        const entries = fs.readdirSync(currentDir, { withFileTypes: true })
        for (const entry of entries) {
          if (!entry.isDirectory()) continue
          if (entry.name === 'node_modules' || entry.name === '.git') continue
          attach(path.join(currentDir, entry.name))
        }
      } catch {
        // ignore unreadable directories
      }
    }

    attach(dir)
  }

  stop(): void {
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer)
    }
    this.pendingTimers.clear()

    for (const watcher of this.watchers) {
      try {
        watcher.close()
      } catch {
        // ignore
      }
    }
    this.watchers = []
    this.watchedRoot = null
  }
}
