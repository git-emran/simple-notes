import { WritrEventBus } from './events/event-bus'
import { VaultWatcher } from './events/vault-watcher'
import { FsBoardRepository } from './repositories/fs-board.repository'
import { FsMetadataRepository } from './repositories/fs-metadata.repository'
import { FsNoteRepository } from './repositories/fs-note.repository'
import { FsWorkspaceRepository } from './repositories/fs-workspace.repository'
import { BoardsService } from './services/boards.service'
import { NotesService } from './services/notes.service'
import { SearchService } from './services/search.service'
import { WorkspaceService } from './services/workspace.service'

export * from './domain/index'
export * from './events/index'
export * from './repositories/index'
export * from './services/index'

export interface CreateWritrContextOptions {
  configDir?: string
  defaultRootDir?: string
  vaultOverride?: string
  trashHandler?: (targetPath: string) => Promise<void>
  enableWatcher?: boolean
}

export interface WritrContext {
  bus: WritrEventBus
  watcher: VaultWatcher
  workspaceRepo: FsWorkspaceRepository
  noteRepo: FsNoteRepository
  boardRepo: FsBoardRepository
  metadataRepo: FsMetadataRepository
  workspaceService: WorkspaceService
  notesService: NotesService
  boardsService: BoardsService
  searchService: SearchService
  close: () => void
}

export const createWritrContext = async (
  options: CreateWritrContextOptions = {}
): Promise<WritrContext> => {
  const bus = new WritrEventBus()
  const watcher = new VaultWatcher(bus)

  const workspaceRepo = new FsWorkspaceRepository({
    configDir: options.configDir,
    defaultRootDir: options.defaultRootDir
  })
  const workspaceService = new WorkspaceService(workspaceRepo, bus, options.vaultOverride)
  const rootDir = await workspaceService.init()

  const onWrite = (targetPath: string) => watcher.markInternalWrite(targetPath)

  const noteRepo = new FsNoteRepository({
    getRootDir: () => workspaceService.getRootDir(),
    trashHandler: options.trashHandler,
    onWrite
  })
  const boardRepo = new FsBoardRepository({ onWrite })
  const metadataRepo = new FsMetadataRepository({ onWrite })

  const notesService = new NotesService(noteRepo, metadataRepo, bus)
  const boardsService = new BoardsService(boardRepo, () => workspaceService.getRootDir(), bus)
  const searchService = new SearchService(noteRepo, metadataRepo)

  if (options.enableWatcher) {
    watcher.start(rootDir)
    bus.on('workspace:switched', ({ rootDir: nextRoot }) => {
      watcher.start(nextRoot)
    })
  }

  return {
    bus,
    watcher,
    workspaceRepo,
    noteRepo,
    boardRepo,
    metadataRepo,
    workspaceService,
    notesService,
    boardsService,
    searchService,
    close: () => {
      watcher.stop()
      bus.clear()
    }
  }
}
