export type NoteInfo = {
  title: string
  lastEditTime: number
}

export type FileNode = {
  id: string
  name: string
  path: string
  type: 'file' | 'folder'
  children?: FileNode[]
  lastEditTime?: number
  todoTotal?: number
  todoCompleted?: number
  firstLine?: string
  isExpanded: boolean
}

export type NoteContent = string

export interface NoteDocument {
  id: string
  title: string
  path: string
  relativePath: string
  content: string
  lastEditTime: number
  todoTotal: number
  todoCompleted: number
  firstLine?: string
}

export interface NoteSearchMatch {
  path: string
  relativePath: string
  name: string
  title: string
  lastEditTime?: number
  firstLine?: string
  snippet?: string
  lineNumber?: number
  score: number
}

export const normalizeSlashPath = (value: string): string => value.replace(/\\/g, '/')

export const isSameOrChildPath = (targetPath: string, parent: string): boolean => {
  const pathN = normalizeSlashPath(targetPath)
  const parentN = normalizeSlashPath(parent)
  return pathN === parentN || pathN.startsWith(`${parentN}/`)
}

export const remapPathPrefix = (
  targetPath: string,
  src: string,
  dest: string
): string | null => {
  const pathN = normalizeSlashPath(targetPath)
  const srcN = normalizeSlashPath(src)
  const destN = normalizeSlashPath(dest)

  if (pathN === srcN) return dest
  if (!pathN.startsWith(`${srcN}/`)) return null

  const remainder = pathN.slice(srcN.length)
  const destSep = dest.includes('\\') ? '\\' : '/'
  const nextN = `${destN}${remainder}`
  return destSep === '/' ? nextN : nextN.replace(/\//g, destSep)
}

export const getBasenameFromPath = (fullPath: string): string => {
  const lastSlash = fullPath.lastIndexOf('/')
  const lastBackslash = fullPath.lastIndexOf('\\')
  const idx = Math.max(lastSlash, lastBackslash)
  return idx === -1 ? fullPath : fullPath.substring(idx + 1)
}

export const getTitleFromFileName = (fileName: string): string => {
  return fileName.replace(/\.(md|markdown|canvas|txt)$/i, '')
}

export const getTodoStats = (content: string): { todoTotal: number; todoCompleted: number } => {
  const todoMatches = content.match(/^\s*[-*]\s+\[( |x|X)\]\s+/gm) ?? []
  const completedMatches = content.match(/^\s*[-*]\s+\[(x|X)\]\s+/gm) ?? []
  return {
    todoTotal: todoMatches.length,
    todoCompleted: completedMatches.length
  }
}

export const getFirstLine = (content: string): string | undefined => {
  const lines = content.split('\n')
  let inFrontmatter = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '---') {
      inFrontmatter = !inFrontmatter
      continue
    }
    if (inFrontmatter) continue
    if (!trimmed) continue
    return trimmed.replace(/^#{1,6}\s+/, '')
  }
  return undefined
}

export const flattenFileNodes = (nodes: FileNode[]): FileNode[] => {
  const output: FileNode[] = []
  for (const node of nodes) {
    if (node.type === 'file') {
      output.push(node)
      continue
    }
    if (node.children?.length) {
      output.push(...flattenFileNodes(node.children))
    }
  }
  return output
}

export const toLocalDateFileName = (date: Date = new Date()): string => {
  const year = date.getFullYear()
  const monthIndex = date.getMonth()
  const day = date.getDate()

  const monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ] as const

  const toOrdinalSuffix = (n: number): string => {
    const mod100 = n % 100
    if (mod100 >= 11 && mod100 <= 13) return 'th'
    const mod10 = n % 10
    if (mod10 === 1) return 'st'
    if (mod10 === 2) return 'nd'
    if (mod10 === 3) return 'rd'
    return 'th'
  }

  const monthName = monthNames[monthIndex] ?? String(monthIndex + 1)
  return `${day}${toOrdinalSuffix(day)} ${monthName}-${year}.md`
}

export const sanitizeNoteFileName = (name: string, defaultExtension = '.md'): string => {
  const trimmed = name.trim()
  if (!trimmed) {
    throw new Error('Note name cannot be empty')
  }
  const hasKnownExt = /\.(md|markdown|txt|canvas)$/i.test(trimmed)
  return hasKnownExt ? trimmed : `${trimmed}${defaultExtension}`
}
