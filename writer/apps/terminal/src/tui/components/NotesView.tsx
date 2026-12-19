import React, { useMemo, useState } from 'react'
import { Box, Text, useInput } from 'ink'
import {
  NOTE_STATUS_VALUES,
  type FileNode,
  type NoteStatus,
  type VaultMetadataState
} from '@writr/core'
import { matchesAction, type KeybindingMap } from '../keybindings.js'

interface FlatRow {
  node: FileNode
  depth: number
}

interface NotesViewProps {
  tree: FileNode[]
  vaultRoot: string
  metadata: VaultMetadataState
  selectedPath: string | null
  noteContent: string
  isCompact: boolean
  width: number
  height: number
  isFocused: boolean
  bindings: KeybindingMap
  onSelectNote: (filePath: string) => void
  onReadNote?: (filePath: string) => Promise<void>
  onCreateNote: (name: string, parentDir?: string) => Promise<void>
  onRenameNote: (srcPath: string, newName: string) => Promise<void>
  onDeleteNote: (targetPath: string) => Promise<void>
  onEditInEditor: (filePath: string) => Promise<void>
  onCycleStatus: (filePath: string) => Promise<void>
  onOpenSearch: () => void
}

type PromptMode =
  | null
  | { kind: 'create'; parentDir?: string; value: string }
  | { kind: 'rename'; targetPath: string; value: string }
  | { kind: 'confirm-delete'; targetPath: string; targetName: string }

function flattenVisibleTree(
  nodes: FileNode[],
  expandedDirs: Set<string>,
  depth = 0
): FlatRow[] {
  const rows: FlatRow[] = []
  for (const node of nodes) {
    rows.push({ node, depth })
    if (node.type === 'folder' && expandedDirs.has(node.path) && node.children?.length) {
      rows.push(...flattenVisibleTree(node.children, expandedDirs, depth + 1))
    }
  }
  return rows
}

function truncateLine(text: string, maxLen: number): string {
  if (maxLen <= 1) return text.slice(0, Math.max(0, maxLen))
  if (text.length <= maxLen) return text
  return `${text.slice(0, maxLen - 1)}…`
}

function wrapTextLines(rawLines: string[], maxWidth: number): string[] {
  const wrapWidth = Math.max(16, maxWidth)
  const out: string[] = []
  for (const raw of rawLines) {
    const line = raw.replace(/\t/g, '  ')
    if (line.length <= wrapWidth) {
      out.push(line)
      continue
    }
    let rest = line
    while (rest.length > wrapWidth) {
      let breakAt = rest.lastIndexOf(' ', wrapWidth)
      if (breakAt <= 0) breakAt = wrapWidth
      out.push(rest.slice(0, breakAt))
      rest = rest.slice(breakAt).replace(/^\s+/, '')
    }
    if (rest.length > 0) out.push(rest)
  }
  return out
}

function statusColor(status: NoteStatus): string {
  if (status === 'active') return 'green'
  if (status === 'on hold') return 'yellow'
  if (status === 'completed') return 'cyan'
  return 'gray'
}

function renderMarkdownLine(line: string, index: number): React.ReactNode {
  if (/^#{1,6}\s+/.test(line)) {
    return (
      <Text key={index} bold color="cyan" wrap="truncate-end">
        {line}
      </Text>
    )
  }
  if (/^\s*[-*]\s+\[(x|X)\]\s+/.test(line)) {
    return (
      <Text key={index} color="green" wrap="truncate-end">
        {line.replace(/[-*]\s+\[(x|X)\]/, '✓')}
      </Text>
    )
  }
  if (/^\s*[-*]\s+\[\s\]\s+/.test(line)) {
    return (
      <Text key={index} color="yellow" wrap="truncate-end">
        {line.replace(/[-*]\s+\[\s\]/, '○')}
      </Text>
    )
  }
  if (/^\s*([-*_]){3,}\s*$/.test(line)) {
    return (
      <Text key={index} dimColor wrap="truncate-end">
        {'─'.repeat(Math.min(line.length, 48))}
      </Text>
    )
  }
  if (/^\s*>/.test(line)) {
    return (
      <Text key={index} italic dimColor wrap="truncate-end">
        {line}
      </Text>
    )
  }
  if (/^\s*```/.test(line)) {
    return (
      <Text key={index} color="magenta" wrap="truncate-end">
        {line}
      </Text>
    )
  }
  return (
    <Text key={index} wrap="truncate-end">
      {line || ' '}
    </Text>
  )
}

export const NotesView: React.FC<NotesViewProps> = ({
  tree,
  vaultRoot,
  metadata,
  selectedPath,
  noteContent,
  isCompact,
  width,
  height,
  isFocused,
  bindings,
  onSelectNote,
  onReadNote,
  onCreateNote,
  onRenameNote,
  onDeleteNote,
  onEditInEditor,
  onCycleStatus,
  onOpenSearch
}) => {
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set())
  const [cursorIndex, setCursorIndex] = useState(0)
  const [scrollOffset, setScrollOffset] = useState(0)
  const [compactFocusPane, setCompactFocusPane] = useState<'list' | 'preview'>('list')
  const [isReadingMode, setIsReadingMode] = useState(false)
  const [prompt, setPrompt] = useState<PromptMode>(null)

  const rows = useMemo(() => flattenVisibleTree(tree, expandedDirs), [tree, expandedDirs])
  const clampedCursor = Math.min(cursorIndex, Math.max(0, rows.length - 1))
  const currentRow = rows[clampedCursor]

  const paneGap = isCompact || isReadingMode ? 0 : 3
  const sidebarWidth = isCompact
    ? width
    : Math.max(24, Math.min(36, Math.floor(width * 0.28)))
  const previewWidth = isReadingMode
    ? width
    : isCompact
      ? width
      : Math.max(20, width - sidebarWidth - paneGap)

  const contentLines = useMemo(
    () => wrapTextLines(noteContent.split('\n'), previewWidth - 2),
    [noteContent, previewWidth]
  )
  const viewportRows = Math.max(5, height - (prompt ? 5 : 3))
  const clampedScroll = Math.min(scrollOffset, Math.max(0, contentLines.length - viewportRows))

  const toRelKey = (fullPath: string): string => {
    const cleanRoot = vaultRoot.replace(/\\/g, '/').replace(/\/+$/, '')
    const cleanPath = fullPath.replace(/\\/g, '/')
    return cleanPath.startsWith(`${cleanRoot}/`)
      ? cleanPath.slice(cleanRoot.length + 1)
      : cleanPath
  }

  useInput(
    (input, key) => {
      if (!isFocused) return

      if (prompt) {
        if (key.escape) {
          setPrompt(null)
          return
        }
        if (prompt.kind === 'confirm-delete') {
          if (input.toLowerCase() === 'y' || key.return) {
            const p = prompt.targetPath
            setPrompt(null)
            void onDeleteNote(p)
          } else if (input.toLowerCase() === 'n') {
            setPrompt(null)
          }
          return
        }
        if (key.return) {
          if (prompt.kind === 'create') {
            const val = prompt.value.trim()
            const parent = prompt.parentDir
            setPrompt(null)
            if (val) void onCreateNote(val, parent)
          } else if (prompt.kind === 'rename') {
            const val = prompt.value.trim()
            const target = prompt.targetPath
            setPrompt(null)
            if (val) void onRenameNote(target, val)
          }
          return
        }
        if (key.backspace || key.delete) {
          setPrompt({ ...prompt, value: prompt.value.slice(0, -1) })
          return
        }
        if (input && !key.ctrl && !key.meta) {
          setPrompt({ ...prompt, value: prompt.value + input })
        }
        return
      }

      if (isReadingMode) {
        if (
          key.escape ||
          key.tab ||
          matchesAction(bindings, 'read', input, key) ||
          matchesAction(bindings, 'navLeft', input, key)
        ) {
          setIsReadingMode(false)
          return
        }
        if (matchesAction(bindings, 'navDown', input, key)) {
          setScrollOffset((s) => Math.min(s + 1, Math.max(0, contentLines.length - viewportRows)))
          return
        }
        if (matchesAction(bindings, 'navUp', input, key)) {
          setScrollOffset((s) => Math.max(0, s - 1))
          return
        }
        if (input === ' ' || matchesAction(bindings, 'scrollDown', input, key)) {
          setScrollOffset((s) =>
            Math.min(
              s + Math.max(3, Math.floor(viewportRows / 2)),
              Math.max(0, contentLines.length - viewportRows)
            )
          )
          return
        }
        if (matchesAction(bindings, 'scrollUp', input, key)) {
          setScrollOffset((s) => Math.max(0, s - Math.max(3, Math.floor(viewportRows / 2))))
          return
        }
        if (input === 'g') {
          setScrollOffset(0)
          return
        }
        if (input === 'G') {
          setScrollOffset(Math.max(0, contentLines.length - viewportRows))
          return
        }
        if (matchesAction(bindings, 'edit', input, key) && selectedPath) {
          void onEditInEditor(selectedPath)
          return
        }
        if (input === 's' && selectedPath) {
          void onCycleStatus(selectedPath)
          return
        }
        if (matchesAction(bindings, 'search', input, key)) {
          setIsReadingMode(false)
          onOpenSearch()
        }
        return
      }

      if (isCompact && key.tab) {
        setCompactFocusPane((p) => (p === 'list' ? 'preview' : 'list'))
        return
      }

      if (matchesAction(bindings, 'search', input, key)) {
        onOpenSearch()
        return
      }

      if (matchesAction(bindings, 'scrollDown', input, key)) {
        setScrollOffset((s) =>
          Math.min(
            s + Math.max(3, Math.floor(viewportRows / 2)),
            Math.max(0, contentLines.length - viewportRows)
          )
        )
        return
      }

      if (matchesAction(bindings, 'scrollUp', input, key)) {
        setScrollOffset((s) => Math.max(0, s - Math.max(3, Math.floor(viewportRows / 2))))
        return
      }

      if (matchesAction(bindings, 'read', input, key)) {
        const target =
          currentRow?.node.type === 'file' ? currentRow.node.path : selectedPath
        if (target) {
          setScrollOffset(0)
          if (onReadNote) {
            void onReadNote(target)
          } else {
            onSelectNote(target)
          }
          setIsReadingMode(true)
        }
        return
      }

      if (matchesAction(bindings, 'navDown', input, key)) {
        if (isCompact && compactFocusPane === 'preview') {
          setScrollOffset((s) => Math.min(s + 1, Math.max(0, contentLines.length - viewportRows)))
        } else {
          const nextIdx = Math.min(clampedCursor + 1, Math.max(0, rows.length - 1))
          setCursorIndex(nextIdx)
          const nextRow = rows[nextIdx]
          if (nextRow?.node.type === 'file') {
            setScrollOffset(0)
            onSelectNote(nextRow.node.path)
          }
        }
        return
      }

      if (matchesAction(bindings, 'navUp', input, key)) {
        if (isCompact && compactFocusPane === 'preview') {
          setScrollOffset((s) => Math.max(0, s - 1))
        } else {
          const nextIdx = Math.max(0, clampedCursor - 1)
          setCursorIndex(nextIdx)
          const nextRow = rows[nextIdx]
          if (nextRow?.node.type === 'file') {
            setScrollOffset(0)
            onSelectNote(nextRow.node.path)
          }
        }
        return
      }

      if (
        matchesAction(bindings, 'navRight', input, key) ||
        matchesAction(bindings, 'open', input, key)
      ) {
        if (!currentRow) return
        if (currentRow.node.type === 'folder') {
          setExpandedDirs((prev) => {
            const next = new Set(prev)
            if (matchesAction(bindings, 'open', input, key) && next.has(currentRow.node.path)) {
              next.delete(currentRow.node.path)
            } else {
              next.add(currentRow.node.path)
            }
            return next
          })
        } else {
          setScrollOffset(0)
          onSelectNote(currentRow.node.path)
          if (isCompact) setCompactFocusPane('preview')
        }
        return
      }

      if (matchesAction(bindings, 'navLeft', input, key)) {
        if (isCompact && compactFocusPane === 'preview') {
          setCompactFocusPane('list')
          return
        }
        if (currentRow?.node.type === 'folder' && expandedDirs.has(currentRow.node.path)) {
          setExpandedDirs((prev) => {
            const next = new Set(prev)
            next.delete(currentRow.node.path)
            return next
          })
        }
        return
      }

      if (matchesAction(bindings, 'create', input, key)) {
        const parentDir =
          currentRow?.node.type === 'folder' ? currentRow.node.path : undefined
        setPrompt({ kind: 'create', parentDir, value: '' })
        return
      }

      if (matchesAction(bindings, 'rename', input, key) && currentRow?.node.type === 'file') {
        setPrompt({
          kind: 'rename',
          targetPath: currentRow.node.path,
          value: currentRow.node.name.replace(/\.md$/i, '')
        })
        return
      }

      if (input === 's' && (selectedPath || currentRow?.node.type === 'file')) {
        const target =
          currentRow?.node.type === 'file' ? currentRow.node.path : selectedPath!
        void onCycleStatus(target)
        return
      }

      if (matchesAction(bindings, 'edit', input, key)) {
        const target =
          currentRow?.node.type === 'file' ? currentRow.node.path : selectedPath
        if (target) {
          void onEditInEditor(target)
        }
        return
      }

      if (matchesAction(bindings, 'delete', input, key) && currentRow) {
        setPrompt({
          kind: 'confirm-delete',
          targetPath: currentRow.node.path,
          targetName: currentRow.node.name
        })
      }
    },
    { isActive: isFocused }
  )

  const visibleSliceStart = Math.max(0, clampedCursor - Math.floor(viewportRows / 2))
  const visibleRows = rows.slice(visibleSliceStart, visibleSliceStart + viewportRows)
  const activeKey = selectedPath ? toRelKey(selectedPath) : ''
  const activeStatus: NoteStatus | undefined = activeKey ? metadata.statuses[activeKey] : undefined
  const activeTag = activeKey ? metadata.tags[activeKey] : undefined
  const visibleContent = contentLines.slice(clampedScroll, clampedScroll + viewportRows)

  const showListPane = !isReadingMode && (!isCompact || compactFocusPane === 'list')
  const showPreviewPane = isReadingMode || !isCompact || compactFocusPane === 'preview'
  const headerHints = isReadingMode
    ? 'j/k:scroll  e:$EDITOR  Esc/r:back'
    : isCompact
      ? 'Tab:preview  r:read  e:edit'
      : 'r:read  e:$EDITOR  s:status  R:rename'
  const metaBadge = `${activeStatus ? `[${activeStatus}] ` : ''}${activeTag ? `#${activeTag} ` : ''}`
  const rightHeaderText = `${metaBadge}${headerHints}`
  const maxTitleLen = Math.max(12, previewWidth - rightHeaderText.length - 4)
  const sidebarRule = '─'.repeat(Math.max(8, sidebarWidth - 2))
  const previewRule = '─'.repeat(Math.max(8, previewWidth - 2))

  return (
    <Box flexDirection="column" height={height} width={width}>
      {prompt && (
        <Box borderStyle="round" borderColor={prompt.kind === 'confirm-delete' ? 'red' : 'yellow'} paddingX={1}>
          {prompt.kind === 'create' && (
            <Text color="yellow">New note name: {prompt.value}▍ (Enter save, Esc cancel)</Text>
          )}
          {prompt.kind === 'rename' && (
            <Text color="yellow">Rename to: {prompt.value}▍ (Enter save, Esc cancel)</Text>
          )}
          {prompt.kind === 'confirm-delete' && (
            <Text color="red">
              Delete "{prompt.targetName}"? [y/N]
            </Text>
          )}
        </Box>
      )}

      <Box flexDirection="row" flexGrow={1}>
        {showListPane && (
          <Box
            flexDirection="column"
            width={sidebarWidth}
            paddingX={1}
            marginRight={showPreviewPane ? paneGap : 0}
          >
            <Box justifyContent="space-between">
              <Text bold color="cyan">
                Notes ({rows.length})
              </Text>
              {isCompact && <Text dimColor>Tab: preview</Text>}
            </Box>
            <Text dimColor>{sidebarRule}</Text>
            {visibleRows.length === 0 ? (
              <Text dimColor>Vault empty (n: new)</Text>
            ) : (
              visibleRows.map((row, idx) => {
                const absoluteIdx = visibleSliceStart + idx
                const isCursor = absoluteIdx === clampedCursor
                const isFolder = row.node.type === 'folder'
                const expanded = isFolder && expandedDirs.has(row.node.path)
                const rel = toRelKey(row.node.path)
                const status = !isFolder ? metadata.statuses[rel] : undefined
                const pinned = !isFolder && metadata.pinned.includes(rel)
                const indent = '  '.repeat(row.depth)
                const prefix = isFolder ? (expanded ? '▾ ' : '▸ ') : pinned ? '★ ' : '• '
                const statusDot = status && !isCursor ? ` ${NOTE_STATUS_VALUES.includes(status) ? '●' : ''}` : ''
                const label = `${indent}${prefix}${row.node.name}`
                const truncated = truncateLine(label, Math.max(10, sidebarWidth - 2 - statusDot.length))

                return (
                  <Box key={row.node.path} justifyContent="space-between">
                    <Text
                      wrap="truncate-end"
                      color={
                        isCursor
                          ? 'black'
                          : row.node.path === selectedPath
                            ? 'cyan'
                            : isFolder
                              ? 'blue'
                              : undefined
                      }
                      backgroundColor={isCursor ? 'cyan' : undefined}
                      bold={isFolder || row.node.path === selectedPath}
                    >
                      {truncated}
                    </Text>
                    {status && !isCursor && NOTE_STATUS_VALUES.includes(status) && (
                      <Text color={statusColor(status)}>●</Text>
                    )}
                  </Box>
                )
              })
            )}
          </Box>
        )}

        {showPreviewPane && (
          <Box flexDirection="column" width={previewWidth} paddingX={1}>
            <Box justifyContent="space-between">
              <Text bold color="white" wrap="truncate-end">
                {truncateLine(
                  selectedPath ? toRelKey(selectedPath) : 'No note selected',
                  maxTitleLen
                )}
              </Text>
              <Text dimColor wrap="truncate-end">
                {rightHeaderText}
              </Text>
            </Box>
            <Text dimColor>{previewRule}</Text>
            <Box flexDirection="column">
              {!selectedPath ? (
                <Text dimColor>Select a note with j/k and Enter, or press n to create one.</Text>
              ) : (
                visibleContent.map((line, i) => renderMarkdownLine(line, clampedScroll + i))
              )}
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  )
}
