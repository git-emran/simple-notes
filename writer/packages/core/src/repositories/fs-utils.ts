import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { appDirectoryName, fileEncoding } from '../domain/constants'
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

export const atomicWriteTextFile = async (
  targetPath: string,
  content: string,
  options?: { expectedMtimeMs?: number }
): Promise<{ path: string; lastEditTime: number }> => {
  const resolved = path.resolve(targetPath)
  await fs.mkdir(path.dirname(resolved), { recursive: true })

  if (options?.expectedMtimeMs !== undefined) {
    try {
      const currentStat = await fs.stat(resolved)
      // Allow 5ms tolerance for filesystem timestamp rounding
      if (Math.abs(currentStat.mtimeMs - options.expectedMtimeMs) > 5) {
        throw new ConflictError(resolved, options.expectedMtimeMs, currentStat.mtimeMs)
      }
    } catch (err) {
      if (err instanceof ConflictError) throw err
      // If file doesn't exist yet and expectedMtimeMs > 0, reject; if 0 or new, proceed
      if (options.expectedMtimeMs > 0) {
        throw err
      }
    }
  }

  const nonce = `${Date.now()}-${randomBytes(4).toString('hex')}`
  const tmpPath = `${resolved}.${nonce}.tmp`

  try {
    await fs.writeFile(tmpPath, content, { encoding: fileEncoding })
    await fs.rename(tmpPath, resolved)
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

export const writeJsonAtomic = async <T>(filePath: string, data: T): Promise<void> => {
  const json = `${JSON.stringify(data, null, 2)}\n`
  await atomicWriteTextFile(filePath, json)
}
