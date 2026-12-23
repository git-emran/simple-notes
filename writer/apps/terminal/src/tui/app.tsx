import path from 'node:path'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, render, Text, useApp, useInput, useStdin } from 'ink'
import {
  atomicWriteTextFile,
  createDefaultKanbanState,
  createEmptyVaultMetadataState,
  createWritrContext,
  flattenFileNodes,
  NOTE_STATUS_VALUES,
  toVaultRelativeKey,
  type FileNode,
  type KanbanState,
  type NoteStatus,
  type VaultMetadataState,
  type WorkspaceSummary,
  type WritrContext
} from '@writr/core'
import { readConfig } from '../cli/config-store.js'
import { CommandPalette, type PaletteCommand } from './components/CommandPalette.js'
import { HelpOverlay } from './components/HelpOverlay.js'
import { KanbanView } from './components/KanbanView.js'
import { NotesView } from './components/NotesView.js'
import { SearchView } from './components/SearchView.js'
import { WorkspacesView } from './components/WorkspacesView.js'
import { runExternalEditorOnFile } from './editor.js'
import { useTerminalSize } from './hooks/useTerminalSize.js'
import {
  createKeybindingMap,
  loadCustomKeybindings,
  matchesAction,
  type KeybindingMap
} from './keybindings.js'

export type ActiveTuiView = 'notes' | 'kanban' | 'workspaces' | 'search'

interface WritrTuiAppProps {
  ctx: WritrContext
  initialBindings: KeybindingMap
  configDir?: string
}

export const WritrTuiApp: React.FC<WritrTuiAppProps> = ({ ctx, initialBindings, configDir }) => {
  const { exit } = useApp()
  const { setRawMode } = useStdin()
  const size = useTerminalSize()

  const [activeView, setActiveView] = useState<ActiveTuiView>('notes')
  const [tree, setTree] = useState<FileNode[]>([])
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [noteContent, setNoteContent] = useState<string>('')
  const [metadata, setMetadata] = useState<VaultMetadataState>(createEmptyVaultMetadataState)
  const [kanbanState, setKanbanState] = useState<KanbanState>(createDefaultKanbanState)
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([])
  const [vaultRoot, setVaultRoot] = useState<string>(() => ctx.workspaceService.getRootDir())

  const [showPalette, setShowPalette] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [showQuitConfirm, setShowQuitConfirm] = useState(false)
  const [isEditingExternal, setIsEditingExternal] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string>('')

  const notify = useCallback((msg: string) => {
    setStatusMessage(msg)
  }, [])

  const loadNoteContent = useCallback(
    async (filePath: string | null) => {
      if (!filePath) {
        setNoteContent('')
        return
      }
      try {
        const text = await ctx.notesService.readFile(filePath)
        setNoteContent(text ?? '')
      } catch {
        setNoteContent('(unable to read note)')
      }
    },
    [ctx]
  )

  const refreshAll = useCallback(async () => {
    const [nextTree, nextMeta, nextBoard, nextWorkspaces] = await Promise.all([
      ctx.notesService.getFileTree(),
      ctx.notesService.getMetadata(),
      ctx.boardsService.getState(),
      ctx.workspaceService.listWorkspaces()
    ])
    const nextRoot = ctx.workspaceService.getRootDir()
    setVaultRoot(nextRoot)
    setTree(nextTree)
    setMetadata(nextMeta)
    setKanbanState(nextBoard)
    setWorkspaces(nextWorkspaces)

    const files = flattenFileNodes(nextTree)
    setSelectedPath((prev) => {
      if (prev && files.some((f) => f.path === prev)) {
        void loadNoteContent(prev)
        return prev
      }
      const first = files[0]?.path ?? null
      void loadNoteContent(first)
      return first
    })
  }, [ctx, loadNoteContent])

  useEffect(() => {
    void refreshAll()

    const unsubs = [
      ctx.bus.on('external:change', () => {
        void refreshAll()
      }),
      ctx.bus.on('workspace:switched', () => {
        void refreshAll()
      })
    ]
    return () => {
      for (const unsub of unsubs) unsub()
    }
  }, [ctx, refreshAll])

  const handleSelectNote = useCallback(
    (filePath: string) => {
      setSelectedPath(filePath)
      void loadNoteContent(filePath)
    },
    [loadNoteContent]
  )

  const handleReadNote = useCallback(
    async (filePath: string) => {
      setSelectedPath(filePath)
      await loadNoteContent(filePath)
    },
    [loadNoteContent]
  )

  const handleCreateNote = useCallback(
    async (name: string, parentDir?: string) => {
      try {
        const doc = await ctx.notesService.createNote({
          name,
          parentDir,
          content: `# ${name}\n\n`
        })
        await refreshAll()
        setSelectedPath(doc.path)
        await loadNoteContent(doc.path)
        notify(`Created ${doc.relativePath}`)
      } catch (err) {
        notify(`Error: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
    [ctx, loadNoteContent, notify, refreshAll]
  )

  const handleRenameNote = useCallback(
    async (srcPath: string, newName: string) => {
      const clean = newName.endsWith('.md') ? newName : `${newName}.md`
      const destPath = path.join(path.dirname(srcPath), clean)
      const ok = await ctx.notesService.movePath(srcPath, destPath)
      if (ok) {
        setSelectedPath(destPath)
        await refreshAll()
        notify(`Renamed to ${clean}`)
      } else {
        notify('Rename failed (destination may already exist)')
      }
    },
    [ctx, notify, refreshAll]
  )

  const handleDeleteNote = useCallback(
    async (targetPath: string) => {
      const ok = await ctx.notesService.deletePath(targetPath, { permanent: true })
      if (ok) {
        if (selectedPath === targetPath) setSelectedPath(null)
        await refreshAll()
        notify(`Deleted ${path.basename(targetPath)}`)
      }
    },
    [ctx, notify, refreshAll, selectedPath]
  )

  const handleCycleStatus = useCallback(
    async (filePath: string) => {
      const rel = toVaultRelativeKey(vaultRoot, filePath)
      const current = metadata.statuses[rel]
      const idx = current ? NOTE_STATUS_VALUES.indexOf(current) : -1
      const nextStatus: NoteStatus | '' =
        idx === -1
          ? NOTE_STATUS_VALUES[0]
          : idx + 1 < NOTE_STATUS_VALUES.length
            ? NOTE_STATUS_VALUES[idx + 1]
            : ''
      const updated = await ctx.notesService.setNoteStatus(filePath, nextStatus)
      setMetadata(updated)
      notify(nextStatus ? `Status -> ${nextStatus}` : 'Status cleared')
    },
    [ctx, metadata.statuses, notify, vaultRoot]
  )

  const handleEditInEditor = useCallback(
    async (filePath: string) => {
      setIsEditingExternal(true)
      try {
        try {
          setRawMode(false)
        } catch {
          // ignore if raw mode not supported in current stdin mock
        }
        if (process.stdout.isTTY) {
          process.stdout.write('\x1b[?25h\x1b[?1049l')
        }
        const cfg = await readConfig({ configDir })
        const res = await runExternalEditorOnFile(filePath, { configEditor: cfg.editor })
        if (res.error) {
          notify(res.error)
        } else {
          notify(res.unchanged ? 'No edits made' : `Saved ${path.basename(filePath)}`)
        }
      } finally {
        if (process.stdout.isTTY) {
          process.stdout.write('\x1b[?1049h\x1b[?25l')
        }
        try {
          setRawMode(true)
        } catch {
          // ignore
        }
        setIsEditingExternal(false)
        await refreshAll()
        await loadNoteContent(filePath)
      }
    },
    [configDir, loadNoteContent, notify, refreshAll, setRawMode]
  )

  const handleExportVaultSnapshot = useCallback(async () => {
    const outPath = path.join(vaultRoot, `writr-export-${Date.now()}.json`)
    const notes = await ctx.notesService.listAllNotes()
    const payload = {
      exportedAt: new Date().toISOString(),
      vaultRoot,
      notesCount: notes.length,
      kanban: kanbanState,
      metadata
    }
    await atomicWriteTextFile(outPath, JSON.stringify(payload, null, 2))
    await refreshAll()
    notify(`Exported snapshot to ${path.basename(outPath)}`)
  }, [ctx, kanbanState, metadata, notify, refreshAll, vaultRoot])

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      {
        id: 'view-notes',
        category: 'View',
        label: 'Switch to Notes Browser',
        shortcut: '1',
        run: () => setActiveView('notes')
      },
      {
        id: 'view-kanban',
        category: 'View',
        label: 'Switch to Kanban Board',
        shortcut: '2',
        run: () => setActiveView('kanban')
      },
      {
        id: 'view-workspaces',
        category: 'View',
        label: 'Switch to Workspaces',
        shortcut: '3',
        run: () => setActiveView('workspaces')
      },
      {
        id: 'view-search',
        category: 'View',
        label: 'Search Notes',
        shortcut: '4 or /',
        run: () => setActiveView('search')
      },
      {
        id: 'note-daily',
        category: 'Note',
        label: "Open / Create Today's Daily Note",
        run: async () => {
          const doc = await ctx.notesService.createDailyNote()
          await refreshAll()
          setSelectedPath(doc.path)
          await loadNoteContent(doc.path)
          setActiveView('notes')
          notify(`Opened ${doc.relativePath}`)
        }
      },
      {
        id: 'note-create',
        category: 'Note',
        label: 'Create Quick Note',
        shortcut: 'n in Notes',
        run: async () => {
          const doc = await ctx.notesService.createNote({ content: '# Quick Note\n\n' })
          await refreshAll()
          setSelectedPath(doc.path)
          await loadNoteContent(doc.path)
          setActiveView('notes')
          notify(`Created ${doc.relativePath}`)
        }
      },
      {
        id: 'board-create',
        category: 'Kanban',
        label: 'Create New Kanban Board',
        shortcut: 'b in Kanban',
        run: async () => {
          const board = await ctx.boardsService.createBoard(`Board ${kanbanState.workspaces.length + 1}`)
          await refreshAll()
          setActiveView('kanban')
          notify(`Created board "${board.name}"`)
        }
      },
      {
        id: 'task-create',
        category: 'Task',
        label: 'Create Quick Task in Active Board',
        shortcut: 'n in Kanban',
        run: async () => {
          const created = await ctx.boardsService.createTask({ text: 'New task' })
          await refreshAll()
          setActiveView('kanban')
          notify(`Added task in ${created.columnTitle}`)
        }
      },
      {
        id: 'export-snapshot',
        category: 'Export',
        label: 'Export Kanban + Metadata Snapshot JSON to Vault',
        run: handleExportVaultSnapshot
      },
      ...workspaces.map((ws) => ({
        id: `ws-${ws.id}`,
        category: 'Workspace',
        label: `Switch workspace -> ${ws.name}`,
        keywords: [ws.path],
        run: async () => {
          await ctx.workspaceService.switchWorkspace(ws.id)
          await refreshAll()
          notify(`Workspace: ${ws.name}`)
        }
      }))
    ],
    [
      ctx,
      handleExportVaultSnapshot,
      kanbanState.workspaces.length,
      loadNoteContent,
      notify,
      refreshAll,
      workspaces
    ]
  )

  // Global shortcuts (bypass text-input collisions while SearchView is active unless Ctrl key)
  useInput((input, key) => {
    if (isEditingExternal) return

    if (key.ctrl && input.toLowerCase() === 'c') {
      exit()
      return
    }

    if (showQuitConfirm) {
      if (input.toLowerCase() === 'y' || key.return) {
        exit()
      } else if (input.toLowerCase() === 'n' || key.escape) {
        setShowQuitConfirm(false)
      }
      return
    }

    if (matchesAction(initialBindings, 'commandPalette', input, key) && !showHelp) {
      if (activeView === 'search' && input === ':') return
      setShowPalette((prev) => !prev)
      return
    }

    if (showPalette || showHelp) return

    if (activeView === 'search') {
      // Allow switching away cleanly with Ctrl+1..4 or Tab navigation
      if (key.ctrl && input === '1') setActiveView('notes')
      if (key.ctrl && input === '2') setActiveView('kanban')
      if (key.ctrl && input === '3') setActiveView('workspaces')
      return
    }

    if (matchesAction(initialBindings, 'help', input, key)) {
      setShowHelp((prev) => !prev)
      return
    }
    if (matchesAction(initialBindings, 'quit', input, key)) {
      setShowQuitConfirm(true)
      return
    }
    if (matchesAction(initialBindings, 'switchNotes', input, key)) {
      setActiveView('notes')
      return
    }
    if (matchesAction(initialBindings, 'switchKanban', input, key)) {
      setActiveView('kanban')
      return
    }
    if (matchesAction(initialBindings, 'switchWorkspaces', input, key)) {
      setActiveView('workspaces')
      return
    }
    if (matchesAction(initialBindings, 'switchSearch', input, key)) {
      setActiveView('search')
    }
  })

  const bodyHeight = Math.max(8, size.rows - 5)
  const modalsClosed = !showPalette && !showHelp && !showQuitConfirm && !isEditingExternal
  const noteCount = useMemo(() => flattenFileNodes(tree).length, [tree])
  const taskCount = useMemo(
    () =>
      kanbanState.workspaces.reduce(
        (sum, b) => sum + b.columns.reduce((cSum, col) => cSum + col.cards.length, 0),
        0
      ),
    [kanbanState]
  )
  const isErrorStatus = statusMessage.startsWith('Error') || statusMessage.toLowerCase().includes('failed')
  const footerHints =
    activeView === 'notes'
      ? 'j/k:nav  r:read  e:edit  Ctrl+P:Palette  ?:Help  q:Quit'
      : activeView === 'kanban'
        ? 'h/l:col  m:move  Space:done  Ctrl+P:Palette  ?:Help  q:Quit'
        : activeView === 'workspaces'
          ? 'Enter:switch  n:add  d:rm  Ctrl+P:Palette  ?:Help  q:Quit'
          : 'Tab:focus  Enter:open  Ctrl+P:Palette  q:Quit'
  const compactFooterHints = 'Ctrl+P:Palette  ?:Help  q:Quit'
  const vaultSummary =
    size.columns >= 84
      ? `${path.basename(vaultRoot) || vaultRoot} · ${noteCount} note${noteCount === 1 ? '' : 's'} · ${taskCount} task${taskCount === 1 ? '' : 's'}`
      : path.basename(vaultRoot) || vaultRoot

  return (
    <Box flexDirection="column" width={size.columns} height={size.rows}>
      {/* Top Navigation & Vault Status Bar */}
      <Box justifyContent="space-between" paddingX={1} borderStyle="round" borderColor="cyan">
        <Box>
          <Text bold color="cyan">
            ◆ WRITR
          </Text>
          <Text dimColor> │ </Text>
          {(
            [
              ['notes', '1:Notes'],
              ['kanban', '2:Kanban'],
              ['workspaces', '3:Workspaces'],
              ['search', '4:Search']
            ] as const
          ).map(([viewKey, label]) => (
            <Box key={viewKey} marginRight={1}>
              <Text
                bold={activeView === viewKey}
                color={activeView === viewKey ? 'black' : 'gray'}
                backgroundColor={activeView === viewKey ? 'cyan' : undefined}
              >
                {` ${label} `}
              </Text>
            </Box>
          ))}
        </Box>
        <Text dimColor wrap="truncate-end">
          {vaultSummary}
        </Text>
      </Box>

      {/* Main Content */}
      <Box flexGrow={1} flexDirection="column">
        {showPalette ? (
          <Box justifyContent="flex-start" alignItems="center" paddingTop={1} flexGrow={1}>
            <CommandPalette
              commands={paletteCommands}
              maxWidth={size.columns}
              maxHeight={bodyHeight}
              onClose={() => setShowPalette(false)}
            />
          </Box>
        ) : showHelp ? (
          <Box justifyContent="center" alignItems="center" flexGrow={1}>
            <HelpOverlay
              bindings={initialBindings}
              maxWidth={size.columns}
              onClose={() => setShowHelp(false)}
            />
          </Box>
        ) : showQuitConfirm ? (
          <Box justifyContent="center" alignItems="center" flexGrow={1}>
            <Box
              flexDirection="column"
              borderStyle="round"
              borderColor="yellow"
              paddingX={2}
              paddingY={1}
            >
              <Text bold color="yellow">
                Quit Writr?
              </Text>
              <Box marginTop={1}>
                <Text>Are you sure you want to exit? </Text>
                <Text bold color="green">
                  [y/Enter]
                </Text>
                <Text> Quit  </Text>
                <Text bold color="red">
                  [n/Esc]
                </Text>
                <Text> Cancel</Text>
              </Box>
            </Box>
          </Box>
        ) : activeView === 'notes' ? (
          <NotesView
            tree={tree}
            vaultRoot={vaultRoot}
            metadata={metadata}
            selectedPath={selectedPath}
            noteContent={noteContent}
            isCompact={size.isCompact}
            width={size.columns}
            height={bodyHeight}
            isFocused={modalsClosed && activeView === 'notes'}
            bindings={initialBindings}
            onSelectNote={handleSelectNote}
            onReadNote={handleReadNote}
            onCreateNote={handleCreateNote}
            onRenameNote={handleRenameNote}
            onDeleteNote={handleDeleteNote}
            onEditInEditor={handleEditInEditor}
            onCycleStatus={handleCycleStatus}
            onOpenSearch={() => setActiveView('search')}
          />
        ) : activeView === 'kanban' ? (
          <KanbanView
            kanbanState={kanbanState}
            width={size.columns}
            height={bodyHeight}
            isFocused={modalsClosed && activeView === 'kanban'}
            bindings={initialBindings}
            onCreateBoard={async (name) => {
              await ctx.boardsService.createBoard(name)
              await refreshAll()
              notify(`Created board "${name}"`)
            }}
            onSwitchBoard={async (id) => {
              await ctx.boardsService.switchBoard(id)
              await refreshAll()
            }}
            onCreateTask={async ({ text, columnId, priority }) => {
              await ctx.boardsService.createTask({ text, columnIdOrTitle: columnId, priority })
              await refreshAll()
              notify(`Added "${text}"`)
            }}
            onUpdateTask={async (taskId, patch) => {
              await ctx.boardsService.updateTask(taskId, patch)
              await refreshAll()
            }}
            onMoveTask={async (taskId, targetColumnId) => {
              const moved = await ctx.boardsService.moveTask(taskId, targetColumnId)
              await refreshAll()
              notify(`Moved -> ${moved.columnTitle}`)
            }}
            onDeleteTask={async (taskId) => {
              await ctx.boardsService.deleteTask(taskId)
              await refreshAll()
              notify('Task deleted')
            }}
          />
        ) : activeView === 'workspaces' ? (
          <WorkspacesView
            workspaces={workspaces}
            width={size.columns}
            height={bodyHeight}
            isFocused={modalsClosed && activeView === 'workspaces'}
            bindings={initialBindings}
            onSwitchWorkspace={async (id) => {
              const switched = await ctx.workspaceService.switchWorkspace(id)
              setSelectedPath(null)
              await refreshAll()
              notify(`Switched workspace -> ${switched.name}`)
            }}
            onAddWorkspace={async (name, dirPath) => {
              const added = await ctx.workspaceService.addWorkspace(name, dirPath)
              await refreshAll()
              notify(`Added workspace "${added.name}"`)
            }}
            onRemoveWorkspace={async (id) => {
              await ctx.workspaceService.removeWorkspace(id)
              await refreshAll()
              notify('Workspace removed')
            }}
          />
        ) : (
          <SearchView
            width={size.columns}
            height={bodyHeight}
            isFocused={modalsClosed && activeView === 'search'}
            bindings={initialBindings}
            onRunSearch={(q) => ctx.searchService.searchNotes({ query: q, limit: 30 })}
            onSelectMatch={(filePath) => {
              setSelectedPath(filePath)
              void loadNoteContent(filePath)
              setActiveView('notes')
            }}
          />
        )}
      </Box>

      {/* Bottom Footer / Status Bar */}
      <Box flexDirection="column">
        <Box paddingX={1}>
          <Text dimColor>{'─'.repeat(Math.max(10, size.columns - 2))}</Text>
        </Box>
        <Box justifyContent="space-between" paddingX={1}>
          <Text color={isErrorStatus ? 'red' : statusMessage ? 'green' : 'gray'}>
            {statusMessage
              ? `${isErrorStatus ? '✗' : '✓'} ${statusMessage}`
              : '● Ready'}
          </Text>
          <Text dimColor>
            {size.columns >= 88 ? footerHints : compactFooterHints}
          </Text>
        </Box>
      </Box>
    </Box>
  )
}

export async function launchTui(options?: {
  configDir?: string
  defaultRootDir?: string
  vaultOverride?: string
}): Promise<number> {
  const ctx = await createWritrContext({
    configDir: options?.configDir,
    defaultRootDir: options?.defaultRootDir,
    vaultOverride: options?.vaultOverride,
    enableWatcher: true
  })

  const bindings = await loadCustomKeybindings(options?.configDir).catch(() =>
    createKeybindingMap()
  )

  let restored = false
  const restoreTerminal = () => {
    if (restored) return
    restored = true
    if (process.stdout.isTTY) {
      process.stdout.write('\x1b[?25h\x1b[?1049l')
    }
  }

  const enterAltScreen = () => {
    if (process.stdout.isTTY) {
      process.stdout.write('\x1b[?1049h\x1b[?25l')
    }
  }

  const handleSignal = () => {
    ctx.close()
    restoreTerminal()
    process.exit(0)
  }

  process.on('SIGINT', handleSignal)
  process.on('SIGTERM', handleSignal)

  enterAltScreen()
  try {
    const instance = render(<WritrTuiApp ctx={ctx} initialBindings={bindings} configDir={options?.configDir} />, {
      exitOnCtrlC: false
    })
    await instance.waitUntilExit()
    return 0
  } finally {
    process.off('SIGINT', handleSignal)
    process.off('SIGTERM', handleSignal)
    ctx.close()
    restoreTerminal()
  }
}
