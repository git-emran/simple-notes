import {
  CreateNote,
  DeleteNote,
  GetNotes,
  ReadNote,
  WriteNote,
  GetFileTree,
  CreateNoteNew,
  CreateCanvasNew,
  CreateDirectory,
  EnsureDirectory,
  DeletePath,
  RevealPath,
  ReadFile,
  WriteFile,
  MovePath,
  ExportNoteToPdf,
  ExportCanvasToPdf,
  ImportImageToNoteFolder,
  ImportImageToRootImageFolder,
  GetRootDir,
  GetDefaultRootDir,
  SelectVaultDirectory,
  SetVaultDirectory,
  ResetVaultDirectory,
  ListFreeAiModels,
  GenerateWithAi,
  CreateTerminalSession,
  GetTerminalSnapshot,
  CloseTerminalSession,
  TerminalDataEvent,
  TerminalExitEvent,
  SaveKanbanState,
  ImportLegacyKanbanState,
  SetNoteStatus,
  SetNoteTag,
  ToggleNotePin,
  ImportLegacyMetadata,
  SearchVaultNotes,
  VaultExternalChangeEvent
} from '@shared/types'
import type { IpcRendererEvent } from 'electron'
import { contextBridge, ipcRenderer } from 'electron'

if (!process.contextIsolated) {
  throw new Error('contextIsolation must be enabled in the BrowserWindow')
}

/* Contextbridge Parameters */
contextBridge.exposeInMainWorld('context', {
  locale: navigator.language,
  getNotes: (...args: Parameters<GetNotes>) => ipcRenderer.invoke('getNotes', ...args),
  readNote: (...args: Parameters<ReadNote>) => ipcRenderer.invoke('readNote', ...args),
  writeNote: (...args: Parameters<WriteNote>) => ipcRenderer.invoke('writeNote', ...args),
  createNote: (...args: Parameters<CreateNote>) => ipcRenderer.invoke('createNote', ...args),
  deleteNote: (...args: Parameters<DeleteNote>) => ipcRenderer.invoke('deleteNote', ...args),
  getFileTree: (...args: Parameters<GetFileTree>) => ipcRenderer.invoke('getFileTree', ...args),
  createNoteNew: (...args: Parameters<CreateNoteNew>) => ipcRenderer.invoke('createNoteNew', ...args),
  createCanvasNew: (...args: Parameters<CreateCanvasNew>) =>
    ipcRenderer.invoke('createCanvasNew', ...args),
  createDirectory: (...args: Parameters<CreateDirectory>) => ipcRenderer.invoke('createDirectory', ...args),
  ensureDirectory: (...args: Parameters<EnsureDirectory>) => ipcRenderer.invoke('ensureDirectory', ...args),
  deletePath: (...args: Parameters<DeletePath>) => ipcRenderer.invoke('deletePath', ...args),
  revealPath: (...args: Parameters<RevealPath>) => ipcRenderer.invoke('revealPath', ...args),
  readFileNew: (...args: Parameters<ReadFile>) => ipcRenderer.invoke('readFileNew', ...args),
  writeFileNew: (...args: Parameters<WriteFile>) => ipcRenderer.invoke('writeFileNew', ...args),
  movePath: (...args: Parameters<MovePath>) => ipcRenderer.invoke('movePath', ...args),
  exportNoteToPdf: (...args: Parameters<ExportNoteToPdf>) => ipcRenderer.invoke('exportNoteToPdf', ...args),
  exportCanvasToPdf: (...args: Parameters<ExportCanvasToPdf>) =>
    ipcRenderer.invoke('exportCanvasToPdf', ...args),
  importImageToNoteFolder: (...args: Parameters<ImportImageToNoteFolder>) =>
    ipcRenderer.invoke('importImageToNoteFolder', ...args),
  importImageToRootImageFolder: (...args: Parameters<ImportImageToRootImageFolder>) =>
    ipcRenderer.invoke('importImageToRootImageFolder', ...args),
  getRootDir: (...args: Parameters<GetRootDir>) => ipcRenderer.invoke('getRootDir', ...args),
  getDefaultRootDir: (...args: Parameters<GetDefaultRootDir>) => ipcRenderer.invoke('getDefaultRootDir', ...args),
  selectVaultDirectory: (...args: Parameters<SelectVaultDirectory>) =>
    ipcRenderer.invoke('selectVaultDirectory', ...args),
  setVaultDirectory: (...args: Parameters<SetVaultDirectory>) =>
    ipcRenderer.invoke('setVaultDirectory', ...args),
  resetVaultDirectory: (...args: Parameters<ResetVaultDirectory>) =>
    ipcRenderer.invoke('resetVaultDirectory', ...args),
  listFreeAiModels: (...args: Parameters<ListFreeAiModels>) => ipcRenderer.invoke('listFreeAiModels', ...args),
  generateWithAi: (...args: Parameters<GenerateWithAi>) => ipcRenderer.invoke('generateWithAi', ...args),
  streamWithAi: (
    params: Parameters<GenerateWithAi>[0],
    callbacks: {
      onChunk: (chunk: string) => void
      onDone: () => void
      onError: (error: string) => void
    }
  ) => {
    const reqId = crypto.randomUUID()
    const listener = (_event: IpcRendererEvent, payload: { reqId: string; type: string; chunk: string; error: string }) => {
      if (payload.reqId !== reqId) return
      if (payload.type === 'chunk') callbacks.onChunk(payload.chunk)
      if (payload.type === 'done') {
        callbacks.onDone()
        ipcRenderer.removeListener('ai-stream-event', listener)
      }
      if (payload.type === 'error') {
        callbacks.onError(payload.error)
        ipcRenderer.removeListener('ai-stream-event', listener)
      }
    }
    ipcRenderer.on('ai-stream-event', listener)
    ipcRenderer.send('start-ai-stream', { ...params, reqId })
    return {
      cancel: () => {
        ipcRenderer.send('cancel-ai-stream', { reqId })
        ipcRenderer.removeListener('ai-stream-event', listener)
      }
    }
  },
  createTerminalSession: (...args: Parameters<CreateTerminalSession>) =>
    ipcRenderer.invoke('terminal:create', ...args),
  getTerminalSnapshot: (...args: Parameters<GetTerminalSnapshot>) => ipcRenderer.invoke('terminal:snapshot', ...args),
  closeTerminalSession: (...args: Parameters<CloseTerminalSession>) => ipcRenderer.invoke('terminal:close', ...args),
  openTerminalWindow: (params?: { sessionId?: string; cwd?: string; tab?: unknown; x?: number; y?: number; width?: number; height?: number }) =>
    ipcRenderer.invoke('terminal:open-window', params),
  openSeparatedWindow: (params?: { sessionId?: string; cwd?: string; tab?: unknown; x?: number; y?: number; width?: number; height?: number }) =>
    ipcRenderer.invoke('window:open-separated', params),
  transferTerminalSession: (sessionId: string) => ipcRenderer.invoke('terminal:transfer', { sessionId }),
  notifyTabDocked: (tabId: string) => ipcRenderer.send('tab:docked', { tabId }),
  onTabDocked: (callback: (payload: { tabId: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { tabId: string }) => callback(payload)
    ipcRenderer.on('tab:docked', listener)
    return () => ipcRenderer.removeListener('tab:docked', listener)
  },
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  writeTerminalInput: (sessionId: string, data: string) => ipcRenderer.send('terminal:input', { sessionId, data }),
  resizeTerminalSession: (sessionId: string, cols: number, rows: number) =>
    ipcRenderer.send('terminal:resize', { sessionId, cols, rows }),
  onTerminalData: (callback: (event: TerminalDataEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: TerminalDataEvent) => callback(payload)
    ipcRenderer.on('terminal:data', listener)
    return () => ipcRenderer.removeListener('terminal:data', listener)
  },
  onTerminalExit: (callback: (event: TerminalExitEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: TerminalExitEvent) => callback(payload)
    ipcRenderer.on('terminal:exit', listener)
    return () => ipcRenderer.removeListener('terminal:exit', listener)
  },
  checkForUpdates: (force?: boolean) => ipcRenderer.invoke('updater:check', { force }),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  restartAndInstall: () => ipcRenderer.invoke('updater:restart-and-install'),
  getUpdaterStatus: () => ipcRenderer.invoke('updater:get-status'),
  getUpdateConfig: () => ipcRenderer.invoke('updater:get-config'),
  getAppVersion: () => ipcRenderer.invoke('updater:get-version'),
  dismissWelcome: (version: string) => ipcRenderer.invoke('updater:dismiss-welcome', version),
  openExternalUrl: (url: string) => ipcRenderer.invoke('open-external', url),
  onUpdaterStatus: (callback: (data: { event: string; payload?: unknown }) => void) => {
    const listener = (_event: IpcRendererEvent, data: { event: string; payload?: unknown }) => callback(data)
    ipcRenderer.on('updater:status', listener)
    return () => ipcRenderer.removeListener('updater:status', listener)
  },
  onNativeSpellcheckMenu: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('spellcheck:native-menu', listener)
    return () => ipcRenderer.removeListener('spellcheck:native-menu', listener)
  },
  onFullscreenChanged: (callback: (isFullscreen: boolean) => void) => {
    const listener = (_event: IpcRendererEvent, isFullscreen: boolean) => callback(isFullscreen)
    ipcRenderer.on('window:fullscreen-changed', listener)
    return () => ipcRenderer.removeListener('window:fullscreen-changed', listener)
  },
  isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  setThemeSource: (source: 'system' | 'light' | 'dark') => ipcRenderer.invoke('theme:set-source', source),
  getSystemThemeInfo: () => ipcRenderer.invoke('theme:get-system-info'),
  onSystemThemeUpdated: (
    callback: (data: { shouldUseDarkColors: boolean; themeSource: string }) => void
  ) => {
    const listener = (
      _event: IpcRendererEvent,
      data: { shouldUseDarkColors: boolean; themeSource: string }
    ) => callback(data)
    ipcRenderer.on('theme:system-updated', listener)
    return () => ipcRenderer.removeListener('theme:system-updated', listener)
  },
  getKanbanState: () => ipcRenderer.invoke('kanban:get'),
  saveKanbanState: (...args: Parameters<SaveKanbanState>) =>
    ipcRenderer.invoke('kanban:save', ...args),
  importLegacyKanbanState: (...args: Parameters<ImportLegacyKanbanState>) =>
    ipcRenderer.invoke('kanban:import-legacy', ...args),
  getVaultMetadata: () => ipcRenderer.invoke('metadata:get'),
  setNoteStatus: (...args: Parameters<SetNoteStatus>) =>
    ipcRenderer.invoke('metadata:set-status', ...args),
  setNoteTag: (...args: Parameters<SetNoteTag>) => ipcRenderer.invoke('metadata:set-tag', ...args),
  toggleNotePin: (...args: Parameters<ToggleNotePin>) =>
    ipcRenderer.invoke('metadata:toggle-pin', ...args),
  importLegacyMetadata: (...args: Parameters<ImportLegacyMetadata>) =>
    ipcRenderer.invoke('metadata:import-legacy', ...args),
  searchVaultNotes: (...args: Parameters<SearchVaultNotes>) =>
    ipcRenderer.invoke('vault:search', ...args),
  onVaultChanged: (callback: (payload: VaultExternalChangeEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: VaultExternalChangeEvent) =>
      callback(payload)
    ipcRenderer.on('vault:changed', listener)
    return () => ipcRenderer.removeListener('vault:changed', listener)
  }
})

