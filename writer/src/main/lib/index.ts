import { fileEncoding, welcomeNoteFileName } from '@shared/constants'
import { NoteInfo } from '@shared/models'
import {
  CreateNote,
  DeleteNote,
  GetNotes,
  ReadNote,
  WriteNote,
  GetFileTree,
  CreateNoteNew,
  CreateDirectory,
  EnsureDirectory,
  DeletePath,
  RevealPath,
  ReadFile,
  WriteFile,
  MovePath,
  ImportImageToNoteFolder,
  ImportImageToRootImageFolder,
  ListFreeAiModels,
  GenerateWithAi
} from '@shared/types'
import {
  generateWithAi as coreGenerateWithAi,
  listFreeAiModels as coreListFreeAiModels,
  streamWithAi as coreStreamWithAi
} from '@writr/core'
import { BrowserWindow, dialog, shell } from 'electron'
import { copy, ensureDir, pathExists, readFile, stat, writeFile } from 'fs-extra'
import { isEmpty } from 'lodash'
import path from 'path'
import welcomeNoteFile from '../../../resources/welcomeNote.md?asset'

import {
  getCoreContext
} from './coreBridge'
import {
  getRootDir,
  getDefaultRootDir,
  selectVaultDirectory,
  setVaultDirectory,
  resetVaultDirectory,
  isCustomVaultSet
} from './vaultConfig'

export {
  getRootDir,
  getDefaultRootDir,
  selectVaultDirectory,
  setVaultDirectory,
  resetVaultDirectory
}

const ensurePathWithinRoot = (candidatePath: string, options?: { allowRoot?: boolean }) => {
  const rootDir = path.resolve(getRootDir())
  const resolvedCandidate = path.resolve(candidatePath)
  const relativePath = path.relative(rootDir, resolvedCandidate)
  const isInsideRoot =
    relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath))

  if (!isInsideRoot) {
    throw new Error(`Path is outside notes root: ${candidatePath}`)
  }

  if (options?.allowRoot === false && resolvedCandidate === rootDir) {
    throw new Error('Operation on root directory is not allowed')
  }

  return resolvedCandidate
}

const getWelcomeContent = async (): Promise<string> => {
  return readFile(welcomeNoteFile, { encoding: fileEncoding })
}

export const getNotes: GetNotes = async () => {
  const ctx = await getCoreContext()
  const notes = await ctx.notesService.listRootNotes()
  if (isEmpty(notes)) {
    const content = await getWelcomeContent()
    const createdPath = await ctx.noteRepo.ensureWelcomeNote(content)
    if (createdPath) {
      return ctx.notesService.listRootNotes()
    }
  }
  return notes
}

export const getNoteInfoFromFilename = async (fileName: string): Promise<NoteInfo> => {
  const fileStats = await stat(path.join(getRootDir(), fileName))
  return {
    title: fileName.replace(/\.md$/, ''),
    lastEditTime: fileStats.mtimeMs
  }
}

export const readNote: ReadNote = async (filename: string) => {
  const ctx = await getCoreContext()
  const doc = await ctx.notesService.getNote(`${filename}.md`)
  return doc.content
}

export const writeNote: WriteNote = async (filename, content) => {
  const ctx = await getCoreContext()
  const filePath = path.join(ctx.notesService.getRootDir(), `${filename}.md`)
  await ctx.notesService.saveNote({ path: filePath, content })
}

export const createNote: CreateNote = async () => {
  const ctx = await getCoreContext()
  const rootDir = ctx.notesService.getRootDir()
  await ensureDir(rootDir)

  const { filePath, canceled } = await dialog.showSaveDialog({
    title: 'New Note',
    defaultPath: `${rootDir}/Untitled.md`,
    buttonLabel: 'Create',
    properties: ['showOverwriteConfirmation'],
    showsTagField: false,
    filters: [{ name: 'Markdown', extensions: ['md'] }]
  })

  if (canceled || !filePath) {
    return false
  }

  const { name: filename, dir: parentDir } = path.parse(filePath)

  if (path.resolve(parentDir) !== path.resolve(rootDir)) {
    await dialog.showMessageBox({
      type: 'error',
      title: 'Creation failed',
      message: `All notes must be saved under ${rootDir}. Avoid using other directories`
    })

    return false
  }

  await ctx.notesService.saveNote({ path: filePath, content: '' })
  return filename
}

export const deleteNote: DeleteNote = async (filename) => {
  const ctx = await getCoreContext()
  const rootDir = ctx.notesService.getRootDir()
  const filePath = path.join(rootDir, `${filename}.md`)
  ensurePathWithinRoot(filePath, { allowRoot: false })

  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Delete Note',
    message: `Are you sure you want to delete ${filename}`,
    buttons: ['Delete', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  })

  if (response === 1) {
    return false
  }

  return ctx.notesService.deletePath(filePath)
}

export const getFileTree: GetFileTree = async () => {
  const ctx = await getCoreContext()
  const rootDir = ctx.notesService.getRootDir()
  await ensureDir(rootDir)

  let tree = await ctx.notesService.getFileTree()
  if (!isCustomVaultSet() && tree.length === 0) {
    const content = await getWelcomeContent().catch(() => `# ${welcomeNoteFileName}`)
    const created = await ctx.noteRepo.ensureWelcomeNote(content)
    if (created) {
      tree = await ctx.notesService.getFileTree()
    }
  }

  return tree
}

export const readFileNew: ReadFile = async (filePath) => {
  const ctx = await getCoreContext()
  const content = await ctx.notesService.readFile(filePath)
  if (content === null) {
    return undefined as unknown as string
  }
  return content
}

export const writeFileNew: WriteFile = async (filePath, content) => {
  const ctx = await getCoreContext()
  await ctx.notesService.saveNote({ path: filePath, content })
}

export const createNoteNew: CreateNoteNew = async (parentDir) => {
  const ctx = await getCoreContext()
  const created = await ctx.notesService.createNote({
    parentDir: parentDir || undefined
  })
  return created.path
}

export const createCanvasNew = async (parentDir?: string) => {
  const ctx = await getCoreContext()
  return ctx.notesService.createCanvas(parentDir)
}

export const createDirectory: CreateDirectory = async (parentDir) => {
  const ctx = await getCoreContext()
  return ctx.notesService.createDirectory(parentDir)
}

export const ensureDirectory: EnsureDirectory = async (dirPath) => {
  const ctx = await getCoreContext()
  return ctx.notesService.ensureDirectory(dirPath)
}

export const deletePath: DeletePath = async (filePath) => {
  try {
    const safePath = ensurePathWithinRoot(filePath, { allowRoot: false })
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: 'Delete',
      message: `Are you sure you want to delete ${path.basename(safePath)}?`,
      buttons: ['Delete', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    })

    if (response === 1) return false

    const ctx = await getCoreContext()
    return ctx.notesService.deletePath(safePath)
  } catch {
    return false
  }
}

export const revealPath: RevealPath = async (filePath) => {
  try {
    const safePath = ensurePathWithinRoot(filePath, { allowRoot: false })
    const exists = await pathExists(safePath)
    if (!exists) return false

    shell.showItemInFolder(safePath)
    return true
  } catch {
    return false
  }
}

export const movePath: MovePath = async (src, dest) => {
  const ctx = await getCoreContext()
  return ctx.notesService.movePath(src, dest)
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

export const exportNoteToPdf = async (
  parentWindow: BrowserWindow,
  notePath: string,
  noteTitle: string,
  content: string
): Promise<boolean> => {
  let printWindow: BrowserWindow | null = null
  try {
    const safeNotePath = ensurePathWithinRoot(notePath)
    const noteDir = path.dirname(safeNotePath)
    const defaultSavePath = path.join(noteDir, `${noteTitle || 'Untitled'}.pdf`)

    const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
      title: 'Export to PDF',
      defaultPath: defaultSavePath,
      buttonLabel: 'Export',
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })

    if (canceled || !filePath) return false

    printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true
      }
    })

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(noteTitle)}</title>
  <style>
    body {
      margin: 40px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #111827;
      background: #ffffff;
    }
    h1 {
      font-size: 20px;
      margin-bottom: 12px;
    }
    pre {
      white-space: pre-wrap;
      word-break: break-word;
      font-family: "JetBrains Mono", "SFMono-Regular", Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      line-height: 1.6;
      margin: 0;
    }
  </style>
</head>
<body>
  <h1>${escapeHtml(noteTitle || 'Untitled')}</h1>
  <pre>${escapeHtml(content)}</pre>
</body>
</html>`

    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    const pdf = await printWindow.webContents.printToPDF({
      printBackground: true,
      margins: {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0
      }
    })
    await writeFile(filePath, pdf)

    return true
  } catch {
    return false
  } finally {
    if (printWindow && !printWindow.isDestroyed()) {
      printWindow.destroy()
    }
  }
}

export const exportCanvasToPdf = async (
  parentWindow: BrowserWindow,
  canvasPath: string,
  canvasTitle: string,
  rect: { x: number; y: number; width: number; height: number }
): Promise<boolean> => {
  let printWindow: BrowserWindow | null = null
  try {
    const safeCanvasPath = ensurePathWithinRoot(canvasPath)
    const canvasDir = path.dirname(safeCanvasPath)
    const defaultSavePath = path.join(canvasDir, `${canvasTitle || 'Untitled'}.pdf`)

    const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
      title: 'Export canvas to PDF',
      defaultPath: defaultSavePath,
      buttonLabel: 'Export',
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })

    if (canceled || !filePath) return false

    const captureRect = {
      x: Math.max(0, Math.round(rect.x)),
      y: Math.max(0, Math.round(rect.y)),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height))
    }

    const image = await parentWindow.webContents.capturePage(captureRect)
    const png = image.toPNG()
    const base64 = png.toString('base64')
    const isLandscape = captureRect.width >= captureRect.height

    printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true
      }
    })

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(canvasTitle || 'Untitled')}</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #ffffff;
    }
    .page {
      width: 100vw;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #ffffff;
    }
    img {
      max-width: 100%;
      max-height: 100%;
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
  </style>
</head>
<body>
  <div class="page">
    <img src="data:image/png;base64,${base64}" alt="Canvas export" />
  </div>
</body>
</html>`

    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    const pdf = await printWindow.webContents.printToPDF({
      printBackground: true,
      landscape: isLandscape,
      pageSize: 'A4',
      margins: {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0
      }
    })
    await writeFile(filePath, pdf)

    return true
  } catch {
    return false
  } finally {
    if (printWindow && !printWindow.isDestroyed()) {
      printWindow.destroy()
    }
  }
}

const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'])

export const importImageToNoteFolder: ImportImageToNoteFolder = async (
  notePath,
  sourceImagePath
) => {
  try {
    const extension = path.extname(sourceImagePath).toLowerCase()
    if (!imageExtensions.has(extension)) return null

    const safeNotePath = ensurePathWithinRoot(notePath)
    const noteDir = path.dirname(safeNotePath)
    ensurePathWithinRoot(noteDir)
    const sourceName = path.basename(sourceImagePath, extension).replace(/[^\w.-]+/g, '-')
    let targetName = `${sourceName || 'image'}${extension}`
    let counter = 1
    let targetPath = path.join(noteDir, targetName)

    while (await pathExists(targetPath)) {
      targetName = `${sourceName || 'image'}-${counter}${extension}`
      targetPath = path.join(noteDir, targetName)
      counter++
    }

    await ensureDir(noteDir)
    await copy(sourceImagePath, targetPath, { overwrite: false, errorOnExist: true })

    return {
      markdownPath: targetName,
      absolutePath: targetPath
    }
  } catch {
    return null
  }
}

export const importImageToRootImageFolder: ImportImageToRootImageFolder = async (source) => {
  try {
    const rootDir = getRootDir()
    const imageDir = ensurePathWithinRoot(path.join(rootDir, 'image'))
    await ensureDir(imageDir)

    const sourcePath = source?.sourcePath
    const fileName = source?.fileName
    const data = source?.data

    const sourceNameForExtension = sourcePath || fileName
    if (!sourceNameForExtension) return null

    const extension = path.extname(sourceNameForExtension).toLowerCase()
    if (!imageExtensions.has(extension)) return null

    const baseName = path.basename(sourceNameForExtension, extension).replace(/[^\w.-]+/g, '-')
    const safeBaseName = baseName || 'image'

    let targetName = `${safeBaseName}${extension}`
    let counter = 1
    let targetPath = path.join(imageDir, targetName)

    while (await pathExists(targetPath)) {
      targetName = `${safeBaseName}-${counter}${extension}`
      targetPath = path.join(imageDir, targetName)
      counter++
    }

    if (sourcePath) {
      await copy(sourcePath, targetPath, { overwrite: false, errorOnExist: true })
    } else if (fileName && data) {
      await writeFile(targetPath, data)
    } else {
      return null
    }

    return {
      markdownPath: `image/${targetName}`,
      absolutePath: targetPath
    }
  } catch {
    return null
  }
}

export const listFreeAiModels: ListFreeAiModels = (apiKey) => coreListFreeAiModels(apiKey)

export const generateWithAi: GenerateWithAi = (params) => coreGenerateWithAi(params)

export const streamWithAiMain = coreStreamWithAi
