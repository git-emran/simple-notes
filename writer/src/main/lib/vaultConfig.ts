import { BrowserWindow, dialog } from 'electron'
import {
  getCachedDefaultRootDir,
  getCachedRootDir,
  getCoreContext,
  initCoreContext,
  isCachedCustomVaultSet
} from './coreBridge'

export const getDefaultRootDir = () => getCachedDefaultRootDir()

export const getRootDir = () => getCachedRootDir()

export const isCustomVaultSet = () => isCachedCustomVaultSet()

export const initVaultConfig = async () => initCoreContext()

export const selectVaultDirectory = async (parentWindow?: BrowserWindow) => {
  const ctx = await getCoreContext()
  const currentRoot = ctx.workspaceService.getRootDir()
  const targetWindow = parentWindow ?? (BrowserWindow.getFocusedWindow() || undefined)
  const result = await dialog.showOpenDialog(targetWindow!, {
    title: 'Select Notes Directory / Vault',
    defaultPath: currentRoot,
    properties: ['openDirectory', 'createDirectory']
  })

  if (result.canceled || !result.filePaths.length) {
    return { canceled: true as const }
  }

  const saved = await ctx.workspaceService.setVaultDirectory(result.filePaths[0])
  return { canceled: false as const, path: saved.path }
}

export const setVaultDirectory = async (dirPath: string) => {
  const ctx = await getCoreContext()
  return ctx.workspaceService.setVaultDirectory(dirPath)
}

export const resetVaultDirectory = async () => {
  const ctx = await getCoreContext()
  return ctx.workspaceService.resetVaultDirectory()
}
