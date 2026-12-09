import type {
  FileNode,
  KanbanState,
  NoteContent,
  NoteInfo,
  NoteSearchMatch,
  NoteStatus
} from '@writr/core/domain'

export type GetNotes = () => Promise<NoteInfo[]>
export type ReadNote = (title: NoteInfo['title']) => Promise<NoteContent>
export type WriteNote = (title: NoteInfo['title'], content: NoteContent) => Promise<void>
export type CreateNote = () => Promise<NoteInfo['title'] | false>
export type DeleteNote = (title: NoteInfo['title']) => Promise<boolean>

export type GetFileTree = () => Promise<FileNode[]>
export type ReadFile = (path: string) => Promise<string>
export type WriteFile = (path: string, content: string) => Promise<void>
export type CreateNoteNew = (parentDir: string) => Promise<string | false>
export type CreateCanvasNew = (parentDir?: string) => Promise<string | false>
export type DeletePath = (path: string) => Promise<boolean>
export type RevealPath = (path: string) => Promise<boolean>
export type CreateDirectory = (parentDir: string) => Promise<string | false>
export type EnsureDirectory = (dirPath: string) => Promise<boolean>
export type MovePath = (src: string, dest: string) => Promise<boolean>
export type ExportNoteToPdf = (notePath: string, noteTitle: string, content: string) => Promise<boolean>
export type ExportCanvasToPdf = (
  canvasPath: string,
  canvasTitle: string,
  rect: { x: number; y: number; width: number; height: number }
) => Promise<boolean>
export type GetRootDir = () => Promise<string>
export type GetDefaultRootDir = () => Promise<string>
export type SelectVaultDirectory = () => Promise<{ canceled: boolean; path?: string }>
export type SetVaultDirectory = (dirPath: string) => Promise<{ success: boolean; path: string }>
export type ResetVaultDirectory = () => Promise<{ success: boolean; path: string }>
export type ImportImageToNoteFolder = (
  notePath: string,
  sourceImagePath: string
) => Promise<{ markdownPath: string; absolutePath: string } | null>
export type ImportImageToRootImageFolder = (source: {
  sourcePath?: string
  fileName?: string
  data?: Uint8Array
}) => Promise<{ markdownPath: string; absolutePath: string } | null>

export type AiModelInfo = {
  id: string
  name: string
}

export type ListFreeAiModels = (apiKey?: string) => Promise<AiModelInfo[]>

export type GenerateWithAiParams = {
  model: string
  prompt: string
  content: string
  apiKey?: string
}

export type GenerateWithAi = (
  params: GenerateWithAiParams
) => Promise<{ text: string } | { error: string }>

export type StreamWithAiParams = GenerateWithAiParams & {
  reqId: string
}

export type StreamWithAiEvent =
  | { type: 'chunk'; reqId: string; chunk: string }
  | { type: 'done'; reqId: string }
  | { type: 'error'; reqId: string; error: string }

export type StreamWithAi = (
  params: GenerateWithAiParams,
  callbacks: {
    onChunk: (chunk: string) => void
    onDone: () => void
    onError: (error: string) => void
  }
) => { cancel: () => void }

export type CreateTerminalSessionParams = {
  cwd?: string
  cols?: number
  rows?: number
}

export type TerminalSessionInfo = {
  sessionId: string
  cwd: string
  shell: string
}

export type TerminalSnapshot = TerminalSessionInfo & {
  buffer: string
  sequence: number
}

export type TerminalDataEvent = {
  sessionId: string
  data: string
  sequence: number
}

export type TerminalExitEvent = {
  sessionId: string
  exitCode: number
  signal?: number
}

export type CreateTerminalSession = (
  params?: CreateTerminalSessionParams
) => Promise<TerminalSessionInfo>
export type GetTerminalSnapshot = (sessionId: string) => Promise<TerminalSnapshot | null>
export type CloseTerminalSession = (sessionId: string) => Promise<void>
export type WriteTerminalInput = (sessionId: string, data: string) => void
export type ResizeTerminalSession = (sessionId: string, cols: number, rows: number) => void
export type OpenTerminalWindowParams = {
  sessionId?: string
  cwd?: string
}
export type OpenTerminalWindow = (params?: OpenTerminalWindowParams) => Promise<boolean>

export type NativeThemeSource = 'system' | 'light' | 'dark'

export type SystemThemeInfo = {
  shouldUseDarkColors: boolean
  themeSource: NativeThemeSource
  shouldUseHighContrastColors?: boolean
  shouldUseInvertedColorScheme?: boolean
}

export type SetThemeSource = (source: NativeThemeSource) => Promise<boolean>
export type GetSystemThemeInfo = () => Promise<SystemThemeInfo>

export type NoteMetadataSnapshot = {
  statuses: Record<string, NoteStatus>
  tags: Record<string, string>
  pinned: string[]
}

export type VaultExternalChangeEvent = {
  eventType: 'rename' | 'change'
  path: string
  kind: 'note' | 'board' | 'metadata' | 'other'
}

export type GetKanbanState = () => Promise<KanbanState>
export type SaveKanbanState = (state: KanbanState) => Promise<KanbanState>
export type ImportLegacyKanbanState = (
  legacyState: unknown
) => Promise<{ migrated: boolean; state: KanbanState }>

export type GetVaultMetadata = () => Promise<NoteMetadataSnapshot>
export type SetNoteStatus = (notePath: string, status: NoteStatus | null | '') => Promise<NoteMetadataSnapshot>
export type SetNoteTag = (notePath: string, tag: string | null) => Promise<NoteMetadataSnapshot>
export type ToggleNotePin = (notePath: string, pinned?: boolean) => Promise<NoteMetadataSnapshot>
export type ImportLegacyMetadata = (legacy: {
  statuses?: Record<string, NoteStatus>
  tags?: Record<string, string>
  pinned?: string[]
}) => Promise<{ migrated: boolean; snapshot: NoteMetadataSnapshot }>

export type SearchVaultNotes = (options: {
  query: string
  status?: string
  tag?: string
  limit?: number
}) => Promise<NoteSearchMatch[]>


