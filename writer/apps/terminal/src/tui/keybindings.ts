import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveAppConfigDir } from '@writr/core'
import type { Key } from 'ink'

export type KeyAction =
  | 'navDown'
  | 'navUp'
  | 'navLeft'
  | 'navRight'
  | 'open'
  | 'create'
  | 'edit'
  | 'read'
  | 'rename'
  | 'delete'
  | 'move'
  | 'search'
  | 'commandPalette'
  | 'help'
  | 'quit'
  | 'switchNotes'
  | 'switchKanban'
  | 'switchWorkspaces'
  | 'switchSearch'
  | 'scrollDown'
  | 'scrollUp'
  | 'cycleBoardNext'
  | 'cycleBoardPrev'

export interface KeybindingEntry {
  action: KeyAction
  keys: string[]
  description: string
}

export const DEFAULT_KEYBINDINGS: KeybindingEntry[] = [
  { action: 'navDown', keys: ['j', 'down'], description: 'Move selection down' },
  { action: 'navUp', keys: ['k', 'up'], description: 'Move selection up' },
  { action: 'navLeft', keys: ['h', 'left'], description: 'Previous column / collapse folder' },
  { action: 'navRight', keys: ['l', 'right'], description: 'Next column / expand folder' },
  { action: 'open', keys: ['enter'], description: 'Open or select item' },
  { action: 'create', keys: ['n'], description: 'Create note / board / task' },
  { action: 'read', keys: ['r'], description: 'Read selected note (full-pane reader)' },
  { action: 'edit', keys: ['e'], description: 'Edit note ($EDITOR) or task' },
  { action: 'rename', keys: ['R'], description: 'Rename selected note' },
  { action: 'delete', keys: ['d'], description: 'Delete selected item' },
  { action: 'move', keys: ['m'], description: 'Move task between columns' },
  { action: 'search', keys: ['/'], description: 'Search notes or filter tasks' },
  { action: 'commandPalette', keys: ['ctrl+p', ':'], description: 'Open command palette' },
  { action: 'help', keys: ['?'], description: 'Toggle keyboard shortcuts help' },
  { action: 'quit', keys: ['q', 'ctrl+c'], description: 'Quit Writr TUI' },
  { action: 'switchNotes', keys: ['1'], description: 'Switch to Notes view' },
  { action: 'switchKanban', keys: ['2'], description: 'Switch to Kanban view' },
  { action: 'switchWorkspaces', keys: ['3'], description: 'Switch to Workspaces view' },
  { action: 'switchSearch', keys: ['4'], description: 'Switch to Search view' },
  { action: 'scrollDown', keys: ['ctrl+d', 'pagedown'], description: 'Scroll preview down' },
  { action: 'scrollUp', keys: ['ctrl+u', 'pageup'], description: 'Scroll preview up' },
  { action: 'cycleBoardPrev', keys: ['['], description: 'Previous Kanban board' },
  { action: 'cycleBoardNext', keys: [']'], description: 'Next Kanban board' }
]

export type KeybindingMap = Record<KeyAction, string[]>

export function createKeybindingMap(
  overrides?: Partial<Record<KeyAction, string[]>>
): KeybindingMap {
  const map = {} as KeybindingMap
  for (const entry of DEFAULT_KEYBINDINGS) {
    const custom = overrides?.[entry.action]
    map[entry.action] = Array.isArray(custom) && custom.length > 0 ? custom : [...entry.keys]
  }
  return map
}

export async function loadCustomKeybindings(configDir?: string): Promise<KeybindingMap> {
  const resolvedDir = resolveAppConfigDir(configDir)
  const filePath = path.join(resolvedDir, 'tui-keybindings.json')
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<Record<KeyAction, string[]>>
    return createKeybindingMap(parsed)
  } catch {
    return createKeybindingMap()
  }
}

export function normalizeInkKey(input: string, key: Key): string {
  if (key.ctrl && input) return `ctrl+${input.toLowerCase()}`
  if (key.meta && input) return `meta+${input.toLowerCase()}`
  if (key.return) return 'enter'
  if (key.escape) return 'escape'
  if (key.upArrow) return 'up'
  if (key.downArrow) return 'down'
  if (key.leftArrow) return 'left'
  if (key.rightArrow) return 'right'
  if (key.pageDown) return 'pagedown'
  if (key.pageUp) return 'pageup'
  if (key.tab) return key.shift ? 'shift+tab' : 'tab'
  if (key.backspace || key.delete) return 'backspace'
  return input
}

export function matchesAction(
  bindings: KeybindingMap,
  action: KeyAction,
  input: string,
  key: Key
): boolean {
  const token = normalizeInkKey(input, key)
  return bindings[action]?.includes(token) ?? false
}
