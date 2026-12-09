import {
  GetNotes,
  ReadNote,
  WriteNote,
  CreateNote,
  DeleteNote,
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
  StreamWithAi,
  CreateTerminalSession,
  GetTerminalSnapshot,
  CloseTerminalSession,
  TerminalDataEvent,
  TerminalExitEvent,
  SetThemeSource,
  GetSystemThemeInfo,
  SystemThemeInfo,
  GetKanbanState,
  SaveKanbanState,
  ImportLegacyKanbanState,
  GetVaultMetadata,
  SetNoteStatus,
  SetNoteTag,
  ToggleNotePin,
  ImportLegacyMetadata,
  SearchVaultNotes,
  VaultExternalChangeEvent
} from '@shared/types'

declare global {
  interface Window {
    context: {
      locale: string
      getNotes: GetNotes
      readNote: ReadNote
      writeNote: WriteNote
      createNote: CreateNote
      deleteNote: DeleteNote
      getFileTree: GetFileTree
      readFileNew: ReadFile
      writeFileNew: WriteFile
      createNoteNew: CreateNoteNew
      createCanvasNew: CreateCanvasNew
      deletePath: DeletePath
      revealPath: RevealPath
      createDirectory: CreateDirectory
      ensureDirectory: EnsureDirectory
      movePath: MovePath
      exportNoteToPdf: ExportNoteToPdf
      exportCanvasToPdf: ExportCanvasToPdf
      importImageToNoteFolder: ImportImageToNoteFolder
      importImageToRootImageFolder: ImportImageToRootImageFolder
      getRootDir: GetRootDir
      getDefaultRootDir: GetDefaultRootDir
      selectVaultDirectory: SelectVaultDirectory
      setVaultDirectory: SetVaultDirectory
      resetVaultDirectory: ResetVaultDirectory
      listFreeAiModels: ListFreeAiModels
      generateWithAi: GenerateWithAi
      streamWithAi: StreamWithAi
      createTerminalSession: CreateTerminalSession
      getTerminalSnapshot: GetTerminalSnapshot
      closeTerminalSession: CloseTerminalSession
      openTerminalWindow: (params?: { sessionId?: string; cwd?: string; tab?: unknown; x?: number; y?: number; width?: number; height?: number }) => Promise<boolean>
      openSeparatedWindow: (params?: { sessionId?: string; cwd?: string; tab?: unknown; x?: number; y?: number; width?: number; height?: number }) => Promise<boolean>
      transferTerminalSession: (sessionId: string) => Promise<boolean>
      notifyTabDocked: (tabId: string) => void
      onTabDocked: (callback: (payload: { tabId: string }) => void) => () => void
      minimizeWindow: () => Promise<void>
      maximizeWindow: () => Promise<void>
      closeWindow: () => Promise<void>
      writeTerminalInput: (sessionId: string, data: string) => void
      resizeTerminalSession: (sessionId: string, cols: number, rows: number) => void
      onTerminalData: (callback: (event: TerminalDataEvent) => void) => () => void
      onTerminalExit: (callback: (event: TerminalExitEvent) => void) => () => void
      checkForUpdates: (force?: boolean) => Promise<{ status: string; error?: string }>
      downloadUpdate: () => Promise<{ status: string; error?: string }>
      restartAndInstall: () => Promise<void>
      getUpdaterStatus: () => Promise<{ event: string; payload?: unknown }>
      getUpdateConfig: () => Promise<{ uuid: string; bucket: number; lastPromptedVersion?: string }>
      getAppVersion: () => Promise<string>
      dismissWelcome: (version: string) => Promise<boolean>
      openExternalUrl: (url: string) => Promise<boolean>
      onUpdaterStatus: (callback: (data: { event: string; payload?: unknown }) => void) => () => void
      onNativeSpellcheckMenu: (callback: () => void) => () => void
      onFullscreenChanged: (callback: (isFullscreen: boolean) => void) => () => void
      isFullscreen: () => Promise<boolean>
      setThemeSource: SetThemeSource
      getSystemThemeInfo: GetSystemThemeInfo
      onSystemThemeUpdated: (callback: (data: SystemThemeInfo) => void) => () => void
      getKanbanState: GetKanbanState
      saveKanbanState: SaveKanbanState
      importLegacyKanbanState: ImportLegacyKanbanState
      getVaultMetadata: GetVaultMetadata
      setNoteStatus: SetNoteStatus
      setNoteTag: SetNoteTag
      toggleNotePin: ToggleNotePin
      importLegacyMetadata: ImportLegacyMetadata
      searchVaultNotes: SearchVaultNotes
      onVaultChanged: (callback: (payload: VaultExternalChangeEvent) => void) => () => void
    }
  }
}

export {}

