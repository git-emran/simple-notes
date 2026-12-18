import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { appDirectoryName, fileEncoding } from '../domain/constants'
import { runExclusive } from '../concurrency'
import { ConflictError, PathOutsideRootError } from '../domain/errors'

export const resolveAppConfigDir = (overrideConfigDir?: string): string => {
  if (overrideConfigDir?.trim()) {
    return path.resolve(overrideConfigDir.trim())
  }
  if (process.env.WRITR_CONFIG_DIR?.trim()) {
    return path.resolve(process.env.WRITR_CONFIG_DIR.trim())
  }

  const home = os.homedir()
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Writer')
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    return path.join(appData, 'Writer')
  }
  const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(home, '.config')
  return path.join(xdgConfig, 'Writer')
}

export const resolveDefaultVaultRootDir = (): string => {
  return path.resolve(path.join(os.homedir(), appDirectoryName))
}

export const pathExists = async (targetPath: string): Promise<boolean> => {
  try {
    await fs.access(targetPath)
    return true
  } catch {
    return false
  }
}

export const ensurePathWithinRoot = (
  rootDir: string,
  candidatePath: string,
  options?: { allowRoot?: boolean }
): string => {
  const resolvedRoot = path.resolve(rootDir)
  const resolvedCandidate = path.isAbsolute(candidatePath)
    ? path.resolve(candidatePath)
    : path.resolve(resolvedRoot, candidatePath)
  const relativePath = path.relative(resolvedRoot, resolvedCandidate)
  const isInsideRoot =
    relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath))

  if (!isInsideRoot) {
    throw new PathOutsideRootError(candidatePath)
  }

  if (options?.allowRoot === false && resolvedCandidate === resolvedRoot) {
    throw new Error('Operation on root directory is not allowed')
  }

  return resolvedCandidate
}

const heldFileLocks = new AsyncLocalStorage<Set<string>>()

export const atomicWriteTextFile = (
  targetPath: string,
  content: string,
  options?: AtomicWriteOptions
): Promise<{ path: string; lastEditTime: number }> => {
  const resolved = path.resolve(targetPath)
  // Guarded writes (stamp supplied) and shared JSON documents are serialized across processes.
  if (options?.expectedMtimeMs !== undefined || options?.lock) {
    return withFileLock(resolved, () => atomicWriteTextFileUnlocked(resolved, content, options))
  }
  if (heldFileLocks.getStore()?.has(resolved)) {
    return atomicWriteTextFileUnlocked(resolved, content, options)
  }
  return runExclusive(resolved, () => atomicWriteTextFileUnlocked(resolved, content, options))
}

const LOCK_STALE_MS = 10_000
const LOCK_TIMEOUT_MS = 15_000

/**
 * Cross-process critical section using atomic mkdir of a hidden `.<file>.lock` directory.
 * Re-entrant within the same async execution context so read-modify-write transactions can hold
 * the lock across load, transform, and atomic save without deadlocking; a lock older than
 * LOCK_STALE_MS (crashed holder) is taken over.
 */
export const withFileLock = async <T>(targetPath: string, fn: () => Promise<T>): Promise<T> => {
  const resolved = path.resolve(targetPath)
  const currentLocks = heldFileLocks.getStore()
  if (currentLocks?.has(resolved)) {
    return fn()
  }
  return runExclusive(resolved, async () => {
    const parentDir = path.dirname(resolved)
    // Dot-prefixed so file trees and search never show it, even briefly.
    const lockDir = path.join(parentDir, `.${path.basename(resolved)}.lock`)
    await fs.mkdir(parentDir, { recursive: true })
    const deadline = Date.now() + LOCK_TIMEOUT_MS
    for (let attempt = 1; ; attempt++) {
      try {
        await fs.mkdir(lockDir)
        break
      } catch (err) {
        const code = (err as { code?: string }).code
        if (code === 'ENOENT') {
          await fs.mkdir(parentDir, { recursive: true })
          continue
        }
        if (code !== 'EEXIST' && code !== 'EPERM' && code !== 'EACCES') throw err
        const stat = await fs.stat(lockDir).catch(() => null)
        if (stat && Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
          await fs.rmdir(lockDir).catch(() => undefined)
          continue
        }
        if (Date.now() > deadline) throw new Error(`Timed out waiting for lock: ${lockDir}`)
        await new Promise((resolve) => setTimeout(resolve, Math.min(3 + attempt * 2, 25) + Math.random() * 5))
      }
    }
    const nextLocks = new Set(currentLocks)
    nextLocks.add(resolved)
    try {
      return await heldFileLocks.run(nextLocks, fn)
    } finally {
      await fs.rmdir(lockDir).catch(() => undefined)
    }
  })
}

export interface AtomicWriteOptions {
  /** Reject with ConflictError if the file changed since this mtime. */
  expectedMtimeMs?: number
  /** Serialize the write across processes (always on when expectedMtimeMs is set). */
  lock?: boolean
}

const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])
const MAX_RENAME_ATTEMPTS = 12

const assertUnchanged = async (resolved: string, expectedMtimeMs: number): Promise<void> => {
  try {
    const currentStat = await fs.stat(resolved)
    if (currentStat.mtimeMs !== expectedMtimeMs) {
      throw new ConflictError(resolved, expectedMtimeMs, currentStat.mtimeMs)
    }
  } catch (err) {
    if (err instanceof ConflictError) throw err
    // If file doesn't exist yet and expectedMtimeMs > 0, reject; if 0 or new, proceed
    if (expectedMtimeMs > 0) {
      throw err
    }
  }
}

const atomicWriteTextFileUnlocked = async (
  resolved: string,
  content: string,
  options?: AtomicWriteOptions
): Promise<{ path: string; lastEditTime: number }> => {
  await fs.mkdir(path.dirname(resolved), { recursive: true })

  const nonce = `${Date.now()}-${randomBytes(4).toString('hex')}`
  const tmpPath = `${resolved}.${nonce}.tmp`

  try {
    await fs.writeFile(tmpPath, content, { encoding: fileEncoding })

    // On Windows, replacing a file that another process is replacing right now fails with EPERM/EBUSY.
    // Retry, but re-verify the concurrency stamp on every attempt so a retry can never overwrite
    // a write that landed in the meantime.
    for (let attempt = 1; ; attempt++) {
      if (options?.expectedMtimeMs !== undefined) {
        await assertUnchanged(resolved, options.expectedMtimeMs)
      }
      try {
        await fs.rename(tmpPath, resolved)
        break
      } catch (err) {
        const code = (err as { code?: string }).code
        if (!code || !TRANSIENT_RENAME_CODES.has(code) || attempt >= MAX_RENAME_ATTEMPTS) throw err
        await new Promise((resolve) => setTimeout(resolve, Math.min(5 * attempt + Math.random() * 10, 60)))
      }
    }

    const nextStat = await fs.stat(resolved)
    return { path: resolved, lastEditTime: nextStat.mtimeMs }
  } catch (err) {
    try {
      await fs.unlink(tmpPath)
    } catch {
      // Ignore cleanup failure
    }
    throw err
  }
}

export const readJsonSafe = async <T>(filePath: string): Promise<T | null> => {
  try {
    const raw = await fs.readFile(filePath, { encoding: fileEncoding })
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export const writeJsonAtomic = async <T>(
  filePath: string,
  data: T,
  options?: { expectedMtimeMs?: number }
): Promise<void> => {
  const json = `${JSON.stringify(data, null, 2)}\n`
  await atomicWriteTextFile(filePath, json, { ...options, lock: true })
}

/** Modification time of a file in ms, or 0 when it does not exist. Used as an optimistic-concurrency stamp. */
export const getFileStamp = async (filePath: string): Promise<number> => {
  try {
    return (await fs.stat(filePath)).mtimeMs
  } catch {
    return 0
  }
}
