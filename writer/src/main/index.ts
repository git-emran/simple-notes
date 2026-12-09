import {
  app,
  shell,
  BrowserWindow,
  ipcMain,
  protocol,
  Menu,
  nativeTheme,
  screen,
  type MenuItemConstructorOptions
} from 'electron'
import { join } from 'path'
import path from 'path'
import { promises as fs } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'

import {
  createNote,
  deleteNote,
  getNotes,
  readNote,
  writeNote,
  getFileTree,
  createNoteNew,
  createCanvasNew,
  createDirectory,
  ensureDirectory,
  deletePath,
  revealPath,
  readFileNew,
  writeFileNew,
  movePath,
  exportNoteToPdf,
  exportCanvasToPdf,
  importImageToNoteFolder,
  importImageToRootImageFolder,
  getRootDir,
  getDefaultRootDir,
  selectVaultDirectory,
  setVaultDirectory,
  resetVaultDirectory,
  listFreeAiModels,
  generateWithAi,
  streamWithAiMain
} from '@/lib'
import {
  disposeCoreContext,
  getCoreContext,
  getKanbanStateMain,
  getVaultMetadataMain,
  importLegacyKanbanMain,
  importLegacyMetadataMain,
  initCoreContext,
  saveKanbanStateMain,
  setNoteStatusMain,
  setNoteTagMain,
  toggleNotePinMain
} from '@/lib/coreBridge'
import {
  closeTerminalSession,
  createTerminalSession,
  disposeTerminalSessionsForSender,
  getTerminalSnapshot,
  resizeTerminalSession,
  transferTerminalSession,
  writeTerminalInput,
} from '@/lib/terminal'
import { initializeUpdater } from './lib/updater'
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
  GetRootDir,
  GetDefaultRootDir,
  SetVaultDirectory,
  ResetVaultDirectory,
  ImportImageToNoteFolder,
  ImportImageToRootImageFolder,
  ListFreeAiModels,
  GenerateWithAi,
  CreateTerminalSession,
  GetTerminalSnapshot,
  CloseTerminalSession,
  SaveKanbanState,
  ImportLegacyKanbanState,
  SetNoteStatus,
  SetNoteTag,
  ToggleNotePin,
  ImportLegacyMetadata,
  SearchVaultNotes
} from '@shared/types'

protocol.registerSchemesAsPrivileged([
  { scheme: 'local-file', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

const getPreferredSpellCheckerLanguages = (availableLanguages: readonly string[]) => {
  const preferred = [
    app.getLocale(),
    ...app.getPreferredSystemLanguages(),
    'en-US',
    'en-GB'
  ]
  const result: string[] = []

  for (const locale of preferred) {
    const normalized = locale.replace('_', '-')
    const exactMatch = availableLanguages.find(
      (language) => language.toLowerCase() === normalized.toLowerCase()
    )

    if (exactMatch && !result.includes(exactMatch)) {
      result.push(exactMatch)
      continue
    }

    const languageCode = normalized.split('-')[0]?.toLowerCase()
    const baseMatch = availableLanguages.find((language) =>
      language.toLowerCase().startsWith(`${languageCode}-`)
    )
    if (baseMatch && !result.includes(baseMatch)) {
      result.push(baseMatch)
    }
  }

  return result.slice(0, 3)
}

const configureSpellChecker = (mainWindow: BrowserWindow) => {
  const { webContents } = mainWindow
  const { session } = webContents

  session.setSpellCheckerEnabled(true)
  const languages = getPreferredSpellCheckerLanguages(session.availableSpellCheckerLanguages)
  if (languages.length > 0) {
    session.setSpellCheckerLanguages(languages)
  }

  webContents.on('context-menu', (event, params) => {
    if (!params.isEditable || !params.spellcheckEnabled || !params.misspelledWord) return

    event.preventDefault()
    webContents.send('spellcheck:native-menu')

    const suggestions = params.dictionarySuggestions.slice(0, 8)
    const template: MenuItemConstructorOptions[] = suggestions.length
      ? suggestions.map((suggestion) => ({
          label: suggestion,
          click: () => webContents.replaceMisspelling(suggestion)
        }))
      : [{ label: 'No suggestions', enabled: false }]

    template.push(
      { type: 'separator' },
      {
        label: `Learn "${params.misspelledWord}"`,
        click: () => session.addWordToSpellCheckerDictionary(params.misspelledWord)
      },
      { type: 'separator' },
      { role: 'cut', enabled: params.editFlags.canCut },
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { role: 'selectAll', enabled: params.editFlags.canSelectAll }
    )

    Menu.buildFromTemplate(template).popup({ window: mainWindow })
  })
}

function createWindow(): void {
  const isMac = process.platform === 'darwin'

  /* Create the browser window. */
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    minWidth: 400,
    minHeight: 300,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    center: true,
    title: 'Writer',
    frame: false,
    transparent: isMac,
    backgroundColor: isMac ? '#00000000' : '#1e1e1e',
    ...(isMac
      ? {
          vibrancy: 'under-window',
          visualEffectState: 'active',
          titleBarStyle: 'hidden',
          trafficLightPosition: { x: 15, y: 10 }
        }
      : {
          titleBarStyle: 'hidden'
        }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      spellcheck: true
    }
  })



  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  const notifyFullscreen = () => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:fullscreen-changed', mainWindow.isFullScreen())
    }
  }

  /* Forward macOS fullscreen state so the renderer can hide the traffic-light spacer */
  mainWindow.on('enter-full-screen', () => notifyFullscreen())
  mainWindow.on('leave-full-screen', () => notifyFullscreen())
  mainWindow.on('enter-html-full-screen', () => notifyFullscreen())
  mainWindow.on('leave-html-full-screen', () => notifyFullscreen())
  mainWindow.on('resize', () => notifyFullscreen())
  mainWindow.on('focus', () => notifyFullscreen())
  mainWindow.webContents.on('did-finish-load', () => notifyFullscreen())

  mainWindow.webContents.once('destroyed', () => {
    disposeTerminalSessionsForSender(mainWindow.webContents)
  })

  configureSpellChecker(mainWindow)

  mainWindow.webContents.setWindowOpenHandler((details) => {
    try {
      const url = new URL(details.url)
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        shell.openExternal(details.url)
      }
    } catch {
      /* ignore invalid URLs */
    }
    return { action: 'deny' }
  })

  initializeUpdater(mainWindow).catch((err) => {
    console.warn('Failed to initialize updater:', err)
  })


  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

interface SeparatedWindowParams {
  tab?: any
  sessionId?: string
  cwd?: string
  x?: number
  y?: number
  width?: number
  height?: number
}

function createSeparatedWindow(params?: SeparatedWindowParams): BrowserWindow {
  const isMac = process.platform === 'darwin'

  let x = params?.x !== undefined ? Math.round(params.x) : undefined
  let y = params?.y !== undefined ? Math.round(params.y) : undefined
  const width = Math.max(400, params?.width ?? 850)
  const height = Math.max(250, params?.height ?? 540)

  if (typeof x === 'number' && typeof y === 'number') {
    try {
      const nearestDisplay = screen.getDisplayNearestPoint({ x, y })
      const { bounds } = nearestDisplay
      x = Math.max(bounds.x, Math.min(x, bounds.x + bounds.width - 200))
      y = Math.max(bounds.y, Math.min(y, bounds.y + bounds.height - 100))
    } catch {
      // fallback to default positioning
    }
  }

  const separatedWindow = new BrowserWindow({
    width,
    height,
    ...(typeof x === 'number' && typeof y === 'number' ? { x, y } : { center: true }),
    minWidth: 400,
    minHeight: 250,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    title: params?.tab?.name || 'Writer',
    frame: false,
    transparent: isMac,
    backgroundColor: isMac ? '#00000000' : '#1e1e1e',
    ...(isMac
      ? {
          vibrancy: 'under-window',
          visualEffectState: 'active',
          titleBarStyle: 'hidden',
          trafficLightPosition: { x: 15, y: 10 }
        }
      : {
          titleBarStyle: 'hidden'
        }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      spellcheck: false
    }
  })

  const effectiveSessionId = params?.sessionId || params?.tab?.terminalSessionId
  if (effectiveSessionId) {
    transferTerminalSession(effectiveSessionId, separatedWindow.webContents)
  }

  separatedWindow.on('ready-to-show', () => {
    separatedWindow.show()
  })

  const showFallbackTimer = setTimeout(() => {
    if (!separatedWindow.isDestroyed() && !separatedWindow.isVisible()) {
      separatedWindow.show()
    }
  }, 600)

  separatedWindow.once('show', () => {
    clearTimeout(showFallbackTimer)
  })

  const notifyFullscreen = () => {
    if (!separatedWindow.isDestroyed()) {
      separatedWindow.webContents.send('window:fullscreen-changed', separatedWindow.isFullScreen())
    }
  }

  separatedWindow.on('enter-full-screen', () => notifyFullscreen())
  separatedWindow.on('leave-full-screen', () => notifyFullscreen())
  separatedWindow.on('enter-html-full-screen', () => notifyFullscreen())
  separatedWindow.on('leave-html-full-screen', () => notifyFullscreen())
  separatedWindow.on('resize', () => notifyFullscreen())
  separatedWindow.on('focus', () => notifyFullscreen())
  separatedWindow.webContents.on('did-finish-load', () => notifyFullscreen())

  separatedWindow.webContents.once('destroyed', () => {
    disposeTerminalSessionsForSender(separatedWindow.webContents)
  })

  separatedWindow.webContents.setWindowOpenHandler((details) => {
    try {
      const url = new URL(details.url)
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        shell.openExternal(details.url)
      }
    } catch {
      /* ignore invalid URLs */
    }
    return { action: 'deny' }
  })

  const query: Record<string, string> = { window: 'separated' }
  if (effectiveSessionId) query['sessionId'] = effectiveSessionId
  if (params?.cwd) query['cwd'] = params.cwd
  if (params?.tab) {
    query['tab'] = typeof params.tab === 'string' ? params.tab : JSON.stringify(params.tab)
  }

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const search = new URLSearchParams(query).toString()
    separatedWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${search}#separated`)
  } else {
    separatedWindow.loadFile(join(__dirname, '../renderer/index.html'), { query, hash: 'separated' })
  }

  return separatedWindow
}

function createTerminalWindow(params?: { sessionId?: string; cwd?: string; tab?: unknown; x?: number; y?: number }): BrowserWindow {
  return createSeparatedWindow(params)
}


const configureApplicationMenu = () => {
  // Work around macOS log spam:
  // "representedObject is not a WeakPtrToElectronMenuModelAsNSObject"
  //
  // The spam is triggered by native text services validating/churning menu items on keypress
  // (notably in Edit/Spelling-related menus). This app doesn't rely on a native application
  // menu for core functionality, so we install a minimal menu on macOS and remove it elsewhere.
  //
  // Note: On macOS, standard clipboard shortcuts (Cmd+C/V/X) are wired up via menu roles.
  // If the app menu does not include the relevant Edit roles, copy/paste can appear "broken"
  // across text inputs (including CodeMirror).
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null)
    return
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [{ role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        { role: 'toggleSpellChecker' },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.electron')
  configureApplicationMenu()
  await initCoreContext()

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  /* IPC test */
  ipcMain.handle('getNotes', (_, ...args: Parameters<GetNotes>) => getNotes(...args))
  ipcMain.handle('readNote', (_, ...args: Parameters<ReadNote>) => readNote(...args))
  ipcMain.handle('writeNote', (_, ...args: Parameters<WriteNote>) => writeNote(...args))
  ipcMain.handle('createNote', (_, ...args: Parameters<CreateNote>) => createNote(...args))
  ipcMain.handle('deleteNote', (_, ...args: Parameters<DeleteNote>) => deleteNote(...args))
  ipcMain.handle('getFileTree', (_, ...args: Parameters<GetFileTree>) => getFileTree(...args))
  ipcMain.handle('createNoteNew', (_, ...args: Parameters<CreateNoteNew>) => createNoteNew(...args))
  ipcMain.handle('createCanvasNew', (_, ...args: Parameters<CreateCanvasNew>) => createCanvasNew(...args))
  ipcMain.handle('createDirectory', (_, ...args: Parameters<CreateDirectory>) => createDirectory(...args))
  ipcMain.handle('ensureDirectory', (_, ...args: Parameters<EnsureDirectory>) => ensureDirectory(...args))
  ipcMain.handle('deletePath', (_, ...args: Parameters<DeletePath>) => deletePath(...args))
  ipcMain.handle('revealPath', (_, ...args: Parameters<RevealPath>) => revealPath(...args))
  ipcMain.handle('readFileNew', (_, ...args: Parameters<ReadFile>) => readFileNew(...args))
  ipcMain.handle('writeFileNew', (_, ...args: Parameters<WriteFile>) => writeFileNew(...args))
  ipcMain.handle('movePath', (_, ...args: Parameters<MovePath>) => movePath(...args))
  ipcMain.handle('exportNoteToPdf', (event, ...args: Parameters<ExportNoteToPdf>) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return false
    return exportNoteToPdf(parent, ...args)
  })
  ipcMain.handle('exportCanvasToPdf', (event, ...args: Parameters<ExportCanvasToPdf>) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return false
    return exportCanvasToPdf(parent, ...args)
  })
  ipcMain.handle('importImageToNoteFolder', (_, ...args: Parameters<ImportImageToNoteFolder>) =>
    importImageToNoteFolder(...args)
  )
  ipcMain.handle('importImageToRootImageFolder', (_, ...args: Parameters<ImportImageToRootImageFolder>) =>
    importImageToRootImageFolder(...args)
  )
  ipcMain.handle('getRootDir', (_, ...args: Parameters<GetRootDir>) => getRootDir(...args))
  ipcMain.handle('getDefaultRootDir', (_, ...args: Parameters<GetDefaultRootDir>) => getDefaultRootDir(...args))
  ipcMain.handle('selectVaultDirectory', (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    return selectVaultDirectory(parent ?? undefined)
  })
  ipcMain.handle('setVaultDirectory', (_, ...args: Parameters<SetVaultDirectory>) => setVaultDirectory(...args))
  ipcMain.handle('resetVaultDirectory', (_, ...args: Parameters<ResetVaultDirectory>) => resetVaultDirectory(...args))
  ipcMain.handle('kanban:get', () => getKanbanStateMain())
  ipcMain.handle('kanban:save', (_, ...args: Parameters<SaveKanbanState>) => saveKanbanStateMain(...args))
  ipcMain.handle('kanban:import-legacy', (_, ...args: Parameters<ImportLegacyKanbanState>) =>
    importLegacyKanbanMain(...args)
  )
  ipcMain.handle('metadata:get', () => getVaultMetadataMain())
  ipcMain.handle('metadata:set-status', (_, ...args: Parameters<SetNoteStatus>) =>
    setNoteStatusMain(...args)
  )
  ipcMain.handle('metadata:set-tag', (_, ...args: Parameters<SetNoteTag>) =>
    setNoteTagMain(...args)
  )
  ipcMain.handle('metadata:toggle-pin', (_, ...args: Parameters<ToggleNotePin>) =>
    toggleNotePinMain(...args)
  )
  ipcMain.handle('metadata:import-legacy', (_, ...args: Parameters<ImportLegacyMetadata>) =>
    importLegacyMetadataMain(...args)
  )
  ipcMain.handle('vault:search', async (_, ...args: Parameters<SearchVaultNotes>) => {
    const ctx = await getCoreContext()
    return ctx.searchService.searchNotes(...args)
  })
  ipcMain.handle('theme:set-source', (_, source: 'system' | 'light' | 'dark') => {

    nativeTheme.themeSource = source
    return nativeTheme.shouldUseDarkColors
  })
  ipcMain.handle('theme:get-system-info', () => ({
    shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
    themeSource: nativeTheme.themeSource,
    shouldUseHighContrastColors: nativeTheme.shouldUseHighContrastColors,
    shouldUseInvertedColorScheme: nativeTheme.shouldUseInvertedColorScheme
  }))

  nativeTheme.on('updated', () => {
    const payload = {
      shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
      themeSource: nativeTheme.themeSource
    }
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('theme:system-updated', payload)
      }
    })
  })

  ipcMain.handle('window:is-fullscreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    return win?.isFullScreen() ?? false
  })
  ipcMain.handle('listFreeAiModels', (_, ...args: Parameters<ListFreeAiModels>) =>
    listFreeAiModels(...args)
  )
  ipcMain.handle('generateWithAi', (_, ...args: Parameters<GenerateWithAi>) => generateWithAi(...args))
  
  const aiStreamControllers = new Map<string, AbortController>()
  ipcMain.on('start-ai-stream', (event, params: { model: string; prompt: string; content: string; apiKey?: string; reqId: string }) => {
    const { reqId } = params
    const controller = new AbortController()
    aiStreamControllers.set(reqId, controller)
    
    const sender = event.sender
    
    streamWithAiMain(
      params,
      (chunk) => {
        if (!sender.isDestroyed()) {
          sender.send('ai-stream-event', { type: 'chunk', reqId, chunk })
        }
      },
      () => {
        if (!sender.isDestroyed()) {
          sender.send('ai-stream-event', { type: 'done', reqId })
        }
        aiStreamControllers.delete(reqId)
      },
      (error) => {
        if (!sender.isDestroyed()) {
          sender.send('ai-stream-event', { type: 'error', reqId, error })
        }
        aiStreamControllers.delete(reqId)
      },
      controller.signal
    )
  })

  ipcMain.on('cancel-ai-stream', (_, { reqId }: { reqId: string }) => {
    const controller = aiStreamControllers.get(reqId)
    if (controller) {
      controller.abort()
      aiStreamControllers.delete(reqId)
    }
  })

  ipcMain.handle('terminal:create', (event, ...args: Parameters<CreateTerminalSession>) =>
    createTerminalSession(event.sender, ...args)
  )
  ipcMain.handle('terminal:snapshot', (event, ...args: Parameters<GetTerminalSnapshot>) =>
    getTerminalSnapshot(event.sender, ...args)
  )
  ipcMain.handle('terminal:close', (event, ...args: Parameters<CloseTerminalSession>) => {
    closeTerminalSession(event.sender, ...args)
  })
  ipcMain.on('terminal:input', (event, payload: { sessionId: string; data: string }) => {
    writeTerminalInput(event.sender, payload.sessionId, payload.data)
  })
  ipcMain.on('terminal:resize', (event, payload: { sessionId: string; cols: number; rows: number }) => {
    resizeTerminalSession(event.sender, payload.sessionId, payload.cols, payload.rows)
  })
  ipcMain.handle('terminal:open-window', (_event, params?: SeparatedWindowParams) => {
    createTerminalWindow(params)
    return true
  })
  ipcMain.handle('window:open-separated', (_event, params?: SeparatedWindowParams) => {
    createSeparatedWindow(params)
    return true
  })
  ipcMain.handle('terminal:transfer', (event, { sessionId }: { sessionId: string }) => {
    if (sessionId) {
      transferTerminalSession(sessionId, event.sender)
      return true
    }
    return false
  })
  ipcMain.on('tab:docked', (event, payload: { tabId: string; sourceWindowId?: number }) => {
    BrowserWindow.getAllWindows().forEach((win) => {
      if (win.webContents.id !== event.sender.id && !win.isDestroyed()) {
        win.webContents.send('tab:docked', payload)
      }
    })
  })
  ipcMain.handle('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    win?.minimize()
  })
  ipcMain.handle('window:maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
  })
  ipcMain.handle('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    win?.close()
  })
  ipcMain.handle('open-external', (_, url: string) => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(url)
        return true
      }
    } catch {
      // ignore
    }
    return false
  })
  
  protocol.handle('local-file', async (request) => {
    try {
      const url = new URL(request.url)
      const hostPart = decodeURIComponent(url.host || '')
      const pathPart = decodeURIComponent(url.pathname || '')
      let filePath = pathPart

      /* Handle malformed URLs like local-file://image.png/ where path becomes "/" */
      if ((filePath === '/' || filePath === '') && hostPart) {
        filePath = hostPart
      }

      /* local-file://host/path -> /host/path on POSIX, host/path on Windows. */
      if (hostPart && pathPart && pathPart !== '/') {
        if (pathPart.startsWith('/')) {
          filePath = `/${hostPart}${pathPart}`
        } else {
          filePath = `${hostPart}/${pathPart}`
        }
      }

      /* Remove leading slash on Windows if present (e.g. /C:/ -> C:/) */
      if (process.platform === 'win32' && filePath.startsWith('/') && !filePath.startsWith('//')) {
          filePath = filePath.slice(1);
      }

      /* Some renderers/inputs may produce URLs like local-file://users/<name>/... */
      /* Normalize to the real macOS/Linux /Users/... path. */
      if (process.platform !== 'win32') {
        if (!filePath.startsWith('/') && /^users\//i.test(filePath)) {
          filePath = `/${filePath}`
        }
        if (filePath.startsWith('/users/')) {
          filePath = `/Users/${filePath.slice('/users/'.length)}`
        }
      }

      /* Normalize POSIX paths like //Users/... -> /Users/... */
      if (process.platform !== 'win32' && filePath.startsWith('//')) {
        filePath = filePath.replace(/^\/+/, '/')
      }

      const resolvedFilePath = path.resolve(filePath)
      const resolvedRootPath = path.resolve(getRootDir())
      const relativePath = path.relative(resolvedRootPath, resolvedFilePath)
      const isInsideRoot =
        relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath))

      if (!isInsideRoot) {
        return new Response('Not Found', { status: 404 })
      }

      const fileStat = await fs.stat(resolvedFilePath)
      if (!fileStat.isFile()) {
        return new Response('Not Found', { status: 404 })
      }
      
      const { Readable } = await import('stream')
      const { createReadStream } = await import('fs')
      const stream = createReadStream(resolvedFilePath)
      
      return new Response(Readable.toWeb(stream) as ReadableStream)
    } catch {
      return new Response('Not Found', { status: 404 })
    }
  })

  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    disposeCoreContext()
    app.quit()
  }
})

app.on('will-quit', () => {
  disposeCoreContext()
})
