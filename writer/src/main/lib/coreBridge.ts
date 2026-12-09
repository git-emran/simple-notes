import { app, shell, BrowserWindow } from 'electron'
import {
  createWritrContext,
  fromVaultRelativeKey,
  resolveDefaultVaultRootDir,
  type KanbanState,
  type NoteStatus,
  type VaultMetadataState,
  type WritrContext
} from '@writr/core'
import type { NoteMetadataSnapshot } from '@shared/types'

let contextPromise: Promise<WritrContext> | null = null
let resolvedContext: WritrContext | null = null

export const getCoreContext = async (): Promise<WritrContext> => {
  if (resolvedContext) return resolvedContext
  if (!contextPromise) {
    contextPromise = createWritrContext({
      configDir: app.getPath('userData'),
      trashHandler: (targetPath) => shell.trashItem(targetPath),
      enableWatcher: true
    }).then((ctx) => {
      resolvedContext = ctx
      ctx.bus.on('external:change', (payload) => {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) {
            win.webContents.send('vault:changed', payload)
          }
        })
      })
      return ctx
    })
  }
  return contextPromise
}

export const initCoreContext = async (): Promise<string> => {
  const ctx = await getCoreContext()
  return ctx.workspaceService.getRootDir()
}

export const getCachedRootDir = (): string => {
  if (resolvedContext) {
    return resolvedContext.workspaceService.getRootDir()
  }
  return resolveDefaultVaultRootDir()
}

export const getCachedDefaultRootDir = (): string => {
  if (resolvedContext) {
    return resolvedContext.workspaceService.getDefaultRootDir()
  }
  return resolveDefaultVaultRootDir()
}

export const isCachedCustomVaultSet = (): boolean => {
  if (resolvedContext) {
    return resolvedContext.workspaceService.isCustomVaultSet()
  }
  return false
}

export const disposeCoreContext = (): void => {
  if (resolvedContext) {
    resolvedContext.close()
    resolvedContext = null
    contextPromise = null
  }
}

export const toMetadataSnapshot = (
  vaultRoot: string,
  meta: VaultMetadataState
): NoteMetadataSnapshot => {
  const statuses: Record<string, NoteStatus> = {}
  for (const [relKey, value] of Object.entries(meta.statuses)) {
    statuses[fromVaultRelativeKey(vaultRoot, relKey)] = value
  }

  const tags: Record<string, string> = {}
  for (const [relKey, value] of Object.entries(meta.tags)) {
    tags[fromVaultRelativeKey(vaultRoot, relKey)] = value
  }

  const pinned = meta.pinned.map((relKey) => fromVaultRelativeKey(vaultRoot, relKey))

  return { statuses, tags, pinned }
}

export const getKanbanStateMain = async (): Promise<KanbanState> => {
  const ctx = await getCoreContext()
  return ctx.boardsService.getState()
}

export const saveKanbanStateMain = async (state: KanbanState): Promise<KanbanState> => {
  const ctx = await getCoreContext()
  return ctx.boardsService.saveState(state)
}

export const importLegacyKanbanMain = async (
  legacyState: unknown
): Promise<{ migrated: boolean; state: KanbanState }> => {
  const ctx = await getCoreContext()
  return ctx.boardsService.importLegacyState(legacyState)
}

export const getVaultMetadataMain = async (): Promise<NoteMetadataSnapshot> => {
  const ctx = await getCoreContext()
  const meta = await ctx.notesService.getMetadata()
  return toMetadataSnapshot(ctx.workspaceService.getRootDir(), meta)
}

export const setNoteStatusMain = async (
  notePath: string,
  status: NoteStatus | null | ''
): Promise<NoteMetadataSnapshot> => {
  const ctx = await getCoreContext()
  const meta = await ctx.notesService.setNoteStatus(notePath, status)
  return toMetadataSnapshot(ctx.workspaceService.getRootDir(), meta)
}

export const setNoteTagMain = async (
  notePath: string,
  tag: string | null
): Promise<NoteMetadataSnapshot> => {
  const ctx = await getCoreContext()
  const meta = await ctx.notesService.setNoteTag(notePath, tag)
  return toMetadataSnapshot(ctx.workspaceService.getRootDir(), meta)
}

export const toggleNotePinMain = async (
  notePath: string,
  pinned?: boolean
): Promise<NoteMetadataSnapshot> => {
  const ctx = await getCoreContext()
  const meta = await ctx.notesService.toggleNotePin(notePath, pinned)
  return toMetadataSnapshot(ctx.workspaceService.getRootDir(), meta)
}

export const importLegacyMetadataMain = async (legacy: {
  statuses?: Record<string, NoteStatus>
  tags?: Record<string, string>
  pinned?: string[]
}): Promise<{ migrated: boolean; snapshot: NoteMetadataSnapshot }> => {
  const ctx = await getCoreContext()
  const result = await ctx.notesService.importLegacyMetadata(legacy)
  return {
    migrated: result.migrated,
    snapshot: toMetadataSnapshot(ctx.workspaceService.getRootDir(), result.state)
  }
}
