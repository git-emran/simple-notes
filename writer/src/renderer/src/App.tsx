import type React from 'react'
import {
  Content,
  RootLayout,
  Sidebar,
  EditorTabs,
  ErrorBoundary,
  FileExplorer,
  SidebarSearch,
  FolderNotesPanel,
  CanvasEditor,
  GlobalCommandPalette
} from './components'
import { MarkdownEditor } from './components/markdown-editor/MarkdownEditor'
import { Tooltip } from './components/Tooltip'
import { UpdateManager } from './components/updater/UpdateManager'
import { MIN_SIDEBAR_WIDTH } from './constants/sidebarLayout'
import { useRef, useState, useEffect, lazy, Suspense } from 'react'

const SettingsPanel = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsPanel })))
const KanbanBoard = lazy(() => import('./components/kanban/KanbanBoard').then((m) => ({ default: m.KanbanBoard })))
const SpreadsheetPanel = lazy(() => import('./components/spreadsheet').then((m) => ({ default: m.SpreadsheetPanel })))
const TerminalTab = lazy(() => import('./components/terminal/TerminalTab').then((m) => ({ default: m.TerminalTab })))
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import {
  activeTabAtom,
  createDailyNoteAtom,
  switchTabByIndexAtom,
  switchTabNextAtom,
  switchTabPrevAtom,
  closeActiveTabAtom,
  restoreClosedTabAtom,
  createCanvasAtom,
  createTerminalTabAtom,
  createSpreadsheetTabAtom,
  createSettingsTabAtom,
  selectedNodeAtom,
  createKanbanTabAtom,
  editorFontAtom,
  editorFontSizeAtom,
  themeModeAtom,
  fileTreeAtom,
  openTabAtom,
  tabsAtom,
  activeTabIdAtom,
  rememberLastStateAtom,
  isDarkModeAtom,
  accentColorAtom,
  transparentBgAtom,
  isCommandPaletteOpenAtom,
  syncKanbanFromCoreAtom,
  syncMetadataFromCoreAtom,
  handleExternalVaultChangeAtom,
  type EditorTab,
  toCssFontFamily,
  getEditorFontStack
} from '@renderer/store'
import {
  VscFiles,
  VscCalendar,
  VscLayoutSidebarLeft,
  VscLayoutSidebarLeftOff,
  VscProject,
  VscSymbolRuler,
  VscTable,
  VscTerminal,
  VscSettingsGear
} from 'react-icons/vsc'

import { applyThemeToDocument } from './themes/themeManager'


const App = () => {
  const contentContainerRef = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [isFullScreen, setIsFullScreen] = useState(false)
  const [isResizing, setIsResizing] = useState(false)
  const [sidebarView, setSidebarView] = useState<'files' | 'search'>('files')
  const [appMode, setAppMode] = useState<'editor' | 'canvas'>('editor')
  const [sidebarWidth, setSidebarWidth] = useState(MIN_SIDEBAR_WIDTH) // default width for FileExplorer
  const [notesPanelWidth, setNotesPanelWidth] = useState(240) // default width for FolderNotesPanel

  useEffect(() => {
    let isMounted = true

    if (window.context?.isFullscreen) {
      window.context
        .isFullscreen()
        .then((fs) => {
          if (isMounted) setIsFullScreen(Boolean(fs))
        })
        .catch(() => {})
    }

    if (window.context?.onFullscreenChanged) {
      const unsub = window.context.onFullscreenChanged((fullscreen) => {
        if (isMounted) setIsFullScreen(Boolean(fullscreen))
      })
      return () => {
        isMounted = false
        unsub()
      }
    }

    return () => {
      isMounted = false
    }
  }, [])

  const isDragging = useRef(false)
  const isDraggingNotes = useRef(false)
  const previousBodyCursor = useRef('')
  const previousBodyUserSelect = useRef('')
  const sidebarWidthRef = useRef(MIN_SIDEBAR_WIDTH)
  const sidebarViewRef = useRef<'files' | 'search'>('files')

  // Keep a ref in sync with state so handlers always read the latest value
  // without needing to be re-registered (which breaks mid-interaction)
  useEffect(() => {
    sidebarWidthRef.current = sidebarWidth
  }, [sidebarWidth])
  useEffect(() => {
    sidebarViewRef.current = sidebarView
  }, [sidebarView])

  const switchTabByIndex = useSetAtom(switchTabByIndexAtom)
  const switchTabNext = useSetAtom(switchTabNextAtom)
  const switchTabPrev = useSetAtom(switchTabPrevAtom)
  const createDailyNote = useSetAtom(createDailyNoteAtom)
  const closeActiveTab = useSetAtom(closeActiveTabAtom)
  const restoreClosedTab = useSetAtom(restoreClosedTabAtom)
  const createCanvas = useSetAtom(createCanvasAtom)
  const createKanbanTab = useSetAtom(createKanbanTabAtom)
  const createTerminalTab = useSetAtom(createTerminalTabAtom)
  const createSpreadsheetTab = useSetAtom(createSpreadsheetTabAtom)
  const createSettingsTab = useSetAtom(createSettingsTabAtom)
  const selectedNode = useAtomValue(selectedNodeAtom)
  const setSelectedNode = useSetAtom(selectedNodeAtom)
  const activeTab = useAtomValue(activeTabAtom)
  const themeMode = useAtomValue(themeModeAtom)
  const editorFont = useAtomValue(editorFontAtom)
  const editorFontSize = useAtomValue(editorFontSizeAtom)
  const accentColor = useAtomValue(accentColorAtom)
  const transparentBg = useAtomValue(transparentBgAtom)
  const fileTree = useAtomValue(fileTreeAtom)
  const openTab = useSetAtom(openTabAtom)
  const [tabs, setTabs] = useAtom(tabsAtom)
  const [activeTabId, setActiveTabId] = useAtom(activeTabIdAtom)
  const [rememberLastState] = useAtom(rememberLastStateAtom)
  const setIsDarkMode = useSetAtom(isDarkModeAtom)
  const setIsCommandPaletteOpen = useSetAtom(isCommandPaletteOpenAtom)
  const syncKanbanFromCore = useSetAtom(syncKanbanFromCoreAtom)
  const syncMetadataFromCore = useSetAtom(syncMetadataFromCoreAtom)
  const handleExternalVaultChange = useSetAtom(handleExternalVaultChangeAtom)

  useEffect(() => {
    void syncKanbanFromCore()
    void syncMetadataFromCore()
    if (!window.context?.onVaultChanged) return
    return window.context.onVaultChanged((payload) => {
      void handleExternalVaultChange(payload)
    })
  }, [handleExternalVaultChange, syncKanbanFromCore, syncMetadataFromCore])

  /* Startup session state loading / resetting */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!rememberLastState) {
      setTabs([{ id: 'tab-1', kind: 'empty', path: null, name: 'New Tab' }])
      setActiveTabId('tab-1')
      setSelectedNode(null)
    } else {
      const active = tabs.find((t) => t.id === activeTabId) ?? tabs[0]
      if (active && active.kind === 'file' && active.path) {
        setSelectedNode({
          id: active.path,
          name: active.name,
          path: active.path,
          type: 'file',
          isExpanded: false
        })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* Auto-open welcome note if it's a first run/empty root */
  useEffect(() => {
    /* Only auto-open Welcome.md when the app root folder has nothing else in it. */
    if (!fileTree || fileTree.length === 0) return
    if (tabs.length !== 1 || tabs[0].kind !== 'empty') return
    if (fileTree.length !== 1) return
    if (fileTree[0].name !== 'Welcome.md') return
    openTab(fileTree[0])
  }, [fileTree, tabs, openTab])

  /* Automatically switch mode based on selected file extension */
  useEffect(() => {
    if (selectedNode?.path) {
      if (selectedNode.path.endsWith('.canvas')) {
        setAppMode('canvas')
      } else if (selectedNode.path.endsWith('.md')) {
        setAppMode('editor')
      }
    }
  }, [selectedNode])

  const handleCanvasClick = async () => {
    if (selectedNode?.path && selectedNode.path.endsWith('.canvas')) {
      /* Already on a canvas file, just ensure mode is correct */
      setAppMode('canvas')
      return
    }

    /* Attempt to create a new canvas file */
    const parentDir =
      selectedNode?.type === 'folder'
        ? selectedNode.path
        : selectedNode?.path?.substring(
            0,
            Math.max(selectedNode.path.lastIndexOf('/'), selectedNode.path.lastIndexOf('\\'))
          ) || ''

    await createCanvas(parentDir)
    setAppMode('canvas')
  }

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')

    const syncTheme = (systemDark?: boolean) => {
      const isSystemDark =
        typeof systemDark === 'boolean' ? systemDark : mediaQuery.matches
      const { isDark } = applyThemeToDocument(themeMode, isSystemDark)
      setIsDarkMode(isDark)
    }

    // Initial sync
    syncTheme()

    // If native system info is available, ensure we reflect it immediately
    if (window.context?.getSystemThemeInfo) {
      window.context
        .getSystemThemeInfo()
        .then((info) => {
          if (info && typeof info.shouldUseDarkColors === 'boolean') {
            syncTheme(info.shouldUseDarkColors)
          }
        })
        .catch(() => {})
    }

    const handleMediaChange = (e: MediaQueryListEvent) => {
      syncTheme(e.matches)
    }

    mediaQuery.addEventListener('change', handleMediaChange)

    let unsubNativeTheme: (() => void) | undefined
    if (window.context?.onSystemThemeUpdated) {
      unsubNativeTheme = window.context.onSystemThemeUpdated((info) => {
        syncTheme(info.shouldUseDarkColors)
      })
    }

    return () => {
      mediaQuery.removeEventListener('change', handleMediaChange)
      if (unsubNativeTheme) {
        unsubNativeTheme()
      }
    }
  }, [themeMode, setIsDarkMode])


  useEffect(() => {
    const root = document.documentElement
    const stack = getEditorFontStack(editorFont).map(toCssFontFamily).join(', ')
    root.style.setProperty('--writr-editor-font-family', stack)
    root.style.setProperty(
      '--writr-editor-font-size',
      `${Math.max(11, Math.min(20, editorFontSize))}px`
    )
  }, [editorFont, editorFontSize])

  /* Apply user-chosen accent color as CSS custom properties */
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--obsidian-accent', accentColor)
    // Parse hex → r,g,b for the dim variant
    const hex = accentColor.replace('#', '')
    const r = parseInt(hex.substring(0, 2), 16)
    const g = parseInt(hex.substring(2, 4), 16)
    const b = parseInt(hex.substring(4, 6), 16)
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      root.style.setProperty('--obsidian-accent-dim', `rgba(${r}, ${g}, ${b}, 0.15)`)
    }
  }, [accentColor])

  /* Toggle transparency mode — adds/removes 'no-transparency' class on <html> */
  useEffect(() => {
    document.documentElement.classList.toggle('no-transparency', !transparentBg)
  }, [transparentBg])

  /* Drag to resize logic */
  useEffect(() => {
    const lockResizeInteraction = () => {
      previousBodyCursor.current = document.body.style.cursor
      previousBodyUserSelect.current = document.body.style.userSelect
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
    }

    const unlockResizeInteraction = () => {
      document.body.style.cursor = previousBodyCursor.current
      document.body.style.userSelect = previousBodyUserSelect.current
    }

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-notes-resize-handle="true"]')) {
        e.preventDefault()
        e.stopPropagation()
        isDraggingNotes.current = true
        setIsResizing(true)
        lockResizeInteraction()
      } else if (target?.closest('[data-sidebar-resize-handle="true"]')) {
        e.preventDefault()
        e.stopPropagation()
        isDragging.current = true
        setIsResizing(true)
        lockResizeInteraction()
      }
    }

    const handleMouseMove = (e: MouseEvent) => {
      if (isDragging.current) {
        e.preventDefault()
        setSidebarWidth(Math.max(MIN_SIDEBAR_WIDTH, e.clientX))
      } else if (isDraggingNotes.current) {
        e.preventDefault()
        setNotesPanelWidth(Math.max(150, e.clientX - sidebarWidthRef.current))
      }
    }

    const handleMouseUp = () => {
      if (isDragging.current || isDraggingNotes.current) {
        isDragging.current = false
        isDraggingNotes.current = false
        setIsResizing(false)
        unlockResizeInteraction()
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      /* Cmd + P (or Ctrl + P) */
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        e.stopPropagation()
        setIsCommandPaletteOpen((prev) => !prev)
        return
      }

      /* Cmd + , */
      if ((e.metaKey || e.ctrlKey) && (e.key === ',' || e.code === 'Comma')) {
        e.preventDefault()
        createSettingsTab()
        return
      }

      /* Esc closes sidebar search */
      if (e.key === 'Escape' && sidebarViewRef.current === 'search') {
        e.preventDefault()
        setSidebarView('files')
        setAppMode('editor')
        return
      }

      /* Alt + H toggles sidebar */
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyH') {
        e.preventDefault()
        setCollapsed((prev) => !prev)
        return
      }

      /* Cmd + W */
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        closeActiveTab()
      }

      /* Cmd + Shift + T */
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault()
        restoreClosedTab()
      }

      /* Cmd + 1-9 (or Ctrl on Windows) */
      if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
        e.preventDefault()
        const index = parseInt(e.key) - 1
        switchTabByIndex(index)
        return
      }

      /* Tab Cycling */
      if (
        ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === '[' || e.key === '{')) ||
        (e.ctrlKey && e.shiftKey && e.key === 'Tab')
      ) {
        e.preventDefault()
        switchTabPrev()
        return
      }

      if (
        ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === ']' || e.key === '}')) ||
        (e.ctrlKey && !e.shiftKey && e.key === 'Tab')
      ) {
        e.preventDefault()
        switchTabNext()
        return
      }
    }

    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    window.addEventListener('keydown', handleKeyDown, true)

    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
      window.removeEventListener('keydown', handleKeyDown, true)
      if (isDragging.current || isDraggingNotes.current) {
        isDragging.current = false
        isDraggingNotes.current = false
        unlockResizeInteraction()
      }
    }
  }, [
    closeActiveTab,
    createSettingsTab,
    restoreClosedTab,
    setIsCommandPaletteOpen,
    switchTabByIndex,
    switchTabNext,
    switchTabPrev
  ])

  return (
    <ErrorBoundary>
      <RootLayout className="obsidian-shell flex-col">
        {/* Persistent Title Bar */}
        <div
          className="h-10 flex shrink-0 bg-[var(--obsidian-titlebar)] border-b border-obsidian-border-soft z-50"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties & { WebkitAppRegion: string }}
        >
          {/* Spacer for Ribbon + Sidebar + Traffic Lights */}
          <div
            className={`flex shrink-0 items-center ${
              isResizing ? '' : 'transition-[width] duration-200 ease-out'
            }`}
            style={{
              width: isFullScreen
                ? (collapsed ? 42 : 42 + sidebarWidth + (sidebarView === 'files' ? notesPanelWidth : 0))
                : Math.max(
                    112,
                    58 +
                      (collapsed ? 0 : sidebarWidth) +
                      (!collapsed && sidebarView === 'files' ? notesPanelWidth : 0)
                  )
            }}
          >
            {/* macOS traffic lights safe area (windowed mode only) */}
            {!isFullScreen && (
              <div
                className={`shrink-0 overflow-hidden ${
                  isResizing ? '' : 'transition-[width] duration-200 ease-out'
                } w-[82px]`}
              />
            )}
            <div className="flex-1" />
            <div
              className={`flex h-full items-center ${
                isFullScreen && collapsed ? 'justify-center w-full' : 'pr-2'
              }`}
            >
              <Tooltip content={collapsed ? 'Show sidebar' : 'Hide sidebar'} position="bottom">
                <button
                  className="writr-titlebar-sidebar-toggle"
                  style={
                    { WebkitAppRegion: 'no-drag' } as React.CSSProperties & {
                      WebkitAppRegion: string
                    }
                  }
                  onClick={() => setCollapsed((prev) => !prev)}
                  aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'}
                >
                  {collapsed ? (
                    <VscLayoutSidebarLeftOff className="w-4 h-4" />
                  ) : (
                    <VscLayoutSidebarLeft className="w-4 h-4" />
                  )}
                </button>
              </Tooltip>
            </div>
          </div>
          {/* Tabs Area */}
          <div className="flex-1 min-w-0 overflow-hidden">
            <EditorTabs />
          </div>
        </div>
        <div className="flex flex-1 overflow-hidden">
          <aside className="obsidian-ribbon">
            <Tooltip content="Files" position="right" icon={<VscFiles className="w-3.5 h-3.5" />}>
              <button
                className={`obsidian-ribbon-btn ${sidebarView === 'files' ? 'is-active' : ''}`}
                onClick={() => {
                  setSidebarView('files')
                  setCollapsed(false)
                  setAppMode('editor')
                }}
              >
                <VscFiles />
              </button>
            </Tooltip>
            <Tooltip
              content="Daily note"
              position="right"
              icon={<VscCalendar className="w-3.5 h-3.5" />}
            >
              <button
                className="obsidian-ribbon-btn"
                onClick={() => {
                  setAppMode('editor')
                  void createDailyNote()
                }}
              >
                <VscCalendar />
              </button>
            </Tooltip>
            <Tooltip
              content="Kanban"
              position="right"
              icon={<VscProject className="w-3.5 h-3.5" />}
            >
              <button
                className={`obsidian-ribbon-btn ${activeTab?.kind === 'kanban' ? 'is-active' : ''}`}
                onClick={() => {
                  createKanbanTab()
                }}
              >
                <VscProject />
              </button>
            </Tooltip>
            <Tooltip
              content="Spreadsheet"
              position="right"
              icon={<VscTable className="w-3.5 h-3.5" />}
            >
              <button
                className={`obsidian-ribbon-btn ${activeTab?.kind === 'spreadsheet' ? 'is-active' : ''}`}
                onClick={() => {
                  createSpreadsheetTab()
                }}
              >
                <VscTable />
              </button>
            </Tooltip>
            <Tooltip
              content="Terminal"
              position="right"
              icon={<VscTerminal className="w-3.5 h-3.5" />}
            >
              <button
                className={`obsidian-ribbon-btn ${activeTab?.kind === 'terminal' ? 'is-active' : ''}`}
                onClick={() => {
                  createTerminalTab()
                }}
              >
                <VscTerminal />
              </button>
            </Tooltip>
            <Tooltip
              content="Canvas"
              position="right"
              icon={<VscSymbolRuler className="w-3.5 h-3.5" />}
            >
              <button
                className={`obsidian-ribbon-btn ${activeTab?.kind === 'file' && appMode === 'canvas' ? 'is-active' : ''}`}
                onClick={handleCanvasClick}
              >
                <VscSymbolRuler />
              </button>
            </Tooltip>
            <div className="flex-1" />
            <Tooltip
              content="Settings"
              position="right"
              icon={<VscSettingsGear className="w-3.5 h-3.5" />}
            >
              <button
                className={`obsidian-ribbon-btn ${activeTab?.kind === 'settings' ? 'is-active' : ''}`}
                onClick={() => createSettingsTab()}
              >
                <VscSettingsGear />
              </button>
            </Tooltip>
          </aside>

          <Sidebar
            collapsed={collapsed}
            isResizing={isResizing}
            width={sidebarWidth}
            minWidth={MIN_SIDEBAR_WIDTH}
            onClose={() => setCollapsed(true)}
          >
            {sidebarView === 'files' ? (
              <FileExplorer
                onSearchRequested={() => {
                  setSidebarView('search')
                  setAppMode('editor')
                }}
              />
            ) : (
              <SidebarSearch
                onCloseRequested={() => {
                  setSidebarView('files')
                  setAppMode('editor')
                }}
              />
            )}
          </Sidebar>

          <div
            className={`h-full flex flex-col relative shrink-0 overflow-hidden ${
              isResizing ? '' : 'transition-[width] duration-200 ease-out'
            }`}
            style={{
              width: !collapsed && sidebarView === 'files' ? notesPanelWidth : 0
            }}
          >
            <div style={{ width: notesPanelWidth, minWidth: notesPanelWidth, height: '100%' }}>
              <FolderNotesPanel style={{ width: notesPanelWidth, height: '100%' }} className="shrink-0" />
            </div>
          </div>

          <Content
            ref={contentContainerRef}
            className="relative h-full flex flex-col obsidian-workspace"
          >
            <div className="flex-1 min-h-0 h-full">
              {/* ── Always-mounted tab panels ──────────────────────────────────
                  Singleton panels (kanban, spreadsheet, terminal) stay in the
                  DOM after first open and are toggled with CSS display so their
                  state (scroll, data, PTY session) is preserved across switches.
                  File / canvas / empty tabs still use a single MarkdownEditor /
                  CanvasEditor because those components read from a shared global
                  atom and cannot safely run in parallel.
              ──────────────────────────────────────────────────────────────── */}

              {/* ── Per-Tab Editor Instances ──────────────────────────────────────
                  Each file tab gets its own fully mounted Markdown/Canvas editor.
                  This preserves native CodeMirror state (scroll, history) instantly
                  when switching tabs via CSS display toggling.
              ──────────────────────────────────────────────────────────────── */}
              {tabs.map((tab) => {
                if (tab.kind !== 'file' && tab.kind !== 'empty') return null
                const isActive = activeTab?.id === tab.id
                const isCanvas = tab.path ? tab.path.endsWith('.canvas') : appMode === 'canvas'
                return (
                  <div
                    key={tab.id}
                    className="h-full w-full flex-col"
                    style={{
                      display: isActive ? 'flex' : 'none'
                    }}
                  >
                    {isCanvas ? (
                      <CanvasEditor tabId={tab.id} path={tab.path} isActive={isActive} />
                    ) : (
                      <MarkdownEditor tabId={tab.id} path={tab.path} isActive={isActive} />
                    )}
                  </div>
                )
              })}

              {/* Kanban — mounted once the tab has been opened */}
              {(() => {
                const kanbanTab = tabs.find((t) => t.kind === 'kanban')
                if (!kanbanTab) return null
                return (
                  <div
                    className="h-full w-full"
                    style={{
                      display: activeTab?.kind === 'kanban' ? 'flex' : 'none',
                      flexDirection: 'column'
                    }}
                  >
                    <Suspense fallback={<div className="h-full w-full flex items-center justify-center text-[var(--obsidian-text-muted)] text-sm">Loading Kanban...</div>}>
                      <KanbanBoard />
                    </Suspense>
                  </div>
                )
              })()}

              {/* Spreadsheet — mounted once the tab has been opened */}
              {(() => {
                const sheetTab = tabs.find((t) => t.kind === 'spreadsheet')
                if (!sheetTab) return null
                const isSheetActive = activeTab?.kind === 'spreadsheet'
                return (
                  <div
                    className="h-full w-full"
                    style={{
                      display: isSheetActive ? 'flex' : 'none',
                      flexDirection: 'column'
                    }}
                  >
                    <Suspense fallback={<div className="h-full w-full flex items-center justify-center text-[var(--obsidian-text-muted)] text-sm">Loading Spreadsheet...</div>}>
                      <SpreadsheetPanel isActive={isSheetActive} />
                    </Suspense>
                  </div>
                )
              })()}

              {/* Terminal tabs — kept mounted once opened to preserve shell state */}
              {tabs
                .filter((t): t is EditorTab & { kind: 'terminal' } => t.kind === 'terminal')
                .map((termTab) => {
                  const isTermActive = activeTab?.id === termTab.id
                  return (
                    <div
                      key={termTab.id}
                      className="h-full w-full"
                      style={{
                        display: isTermActive ? 'flex' : 'none',
                        flexDirection: 'column'
                      }}
                    >
                      <Suspense
                        fallback={
                          <div className="h-full w-full flex items-center justify-center text-[var(--obsidian-text-muted)] text-sm">
                            Loading Terminal...
                          </div>
                        }
                      >
                        <TerminalTab
                          tab={termTab}
                          isActive={isTermActive}
                        />
                      </Suspense>
                    </div>
                  )
                })}

              {/* Settings — mounted once the tab has been opened */}
              {(() => {
                const settingsTab = tabs.find((t) => t.kind === 'settings')
                if (!settingsTab) return null
                return (
                  <div
                    className="h-full w-full"
                    style={{
                      display: activeTab?.kind === 'settings' ? 'flex' : 'none',
                      flexDirection: 'column'
                    }}
                  >
                    <Suspense fallback={<div className="h-full w-full flex items-center justify-center text-[var(--obsidian-text-muted)] text-sm">Loading Settings...</div>}>
                      <SettingsPanel />
                    </Suspense>
                  </div>
                )
              })()}
            </div>
            <UpdateManager />
            <GlobalCommandPalette />
          </Content>
        </div>
      </RootLayout>
    </ErrorBoundary>
  )
}

export default App
