import { isSameOrChildPath, normalizeSlashPath, remapPathPrefix } from './note'

export const NOTE_STATUS_VALUES = ['active', 'on hold', 'completed', 'dropped'] as const

export type NoteStatus = (typeof NOTE_STATUS_VALUES)[number]

export interface VaultMetadataState {
  version: 1
  statuses: Record<string, NoteStatus>
  tags: Record<string, string>
  pinned: string[]
}

export const createEmptyVaultMetadataState = (): VaultMetadataState => ({
  version: 1,
  statuses: {},
  tags: {},
  pinned: []
})

export const isValidNoteStatus = (value: unknown): value is NoteStatus =>
  typeof value === 'string' && (NOTE_STATUS_VALUES as readonly string[]).includes(value)

export const toVaultRelativeKey = (vaultRoot: string, notePath: string): string => {
  const rootN = normalizeSlashPath(vaultRoot).replace(/\/+$/, '')
  const pathN = normalizeSlashPath(notePath)

  if (pathN === rootN) return ''
  if (pathN.startsWith(`${rootN}/`)) {
    return pathN.slice(rootN.length + 1)
  }
  return pathN
}

export const fromVaultRelativeKey = (vaultRoot: string, key: string): string => {
  const sep = vaultRoot.includes('\\') ? '\\' : '/'
  const cleanRoot = vaultRoot.replace(/[\\/]+$/, '')
  const cleanKey = key.replace(/^[\\/]+/, '')
  if (!cleanKey) return cleanRoot
  return `${cleanRoot}${sep}${sep === '\\' ? cleanKey.replace(/\//g, '\\') : cleanKey}`
}

export const normalizeVaultMetadataState = (raw: unknown): VaultMetadataState => {
  if (!raw || typeof raw !== 'object') {
    return createEmptyVaultMetadataState()
  }
  const obj = raw as Record<string, unknown>

  const statuses: Record<string, NoteStatus> = {}
  if (obj.statuses && typeof obj.statuses === 'object' && !Array.isArray(obj.statuses)) {
    for (const [key, value] of Object.entries(obj.statuses as Record<string, unknown>)) {
      if (key.trim() && isValidNoteStatus(value)) {
        statuses[normalizeSlashPath(key)] = value
      }
    }
  }

  const tags: Record<string, string> = {}
  if (obj.tags && typeof obj.tags === 'object' && !Array.isArray(obj.tags)) {
    for (const [key, value] of Object.entries(obj.tags as Record<string, unknown>)) {
      if (key.trim() && typeof value === 'string' && value.trim()) {
        tags[normalizeSlashPath(key)] = value.trim()
      }
    }
  }

  const pinnedSet = new Set<string>()
  if (Array.isArray(obj.pinned)) {
    for (const item of obj.pinned) {
      if (typeof item === 'string' && item.trim()) {
        pinnedSet.add(normalizeSlashPath(item.trim()))
      }
    }
  }

  return {
    version: 1,
    statuses,
    tags,
    pinned: Array.from(pinnedSet)
  }
}

export const remapVaultMetadataKeys = (
  state: VaultMetadataState,
  srcKey: string,
  destKey: string
): VaultMetadataState => {
  const srcN = normalizeSlashPath(srcKey)
  const destN = normalizeSlashPath(destKey)

  const remapRecord = <T>(record: Record<string, T>): Record<string, T> => {
    const next: Record<string, T> = {}
    for (const [key, value] of Object.entries(record)) {
      if (isSameOrChildPath(key, srcN)) {
        const mapped = remapPathPrefix(key, srcN, destN)
        if (mapped) next[normalizeSlashPath(mapped)] = value
      } else {
        next[key] = value
      }
    }
    return next
  }

  const nextPinned = Array.from(
    new Set(
      state.pinned.map((key) => {
        if (!isSameOrChildPath(key, srcN)) return key
        return normalizeSlashPath(remapPathPrefix(key, srcN, destN) ?? key)
      })
    )
  )

  return {
    version: 1,
    statuses: remapRecord(state.statuses),
    tags: remapRecord(state.tags),
    pinned: nextPinned
  }
}
