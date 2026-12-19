import React, { useMemo, useState } from 'react'
import { Box, Text, useInput } from 'ink'
import type { KanbanCard, KanbanCardPriority, KanbanState } from '@writr/core'
import { matchesAction, type KeybindingMap } from '../keybindings.js'

interface KanbanViewProps {
  kanbanState: KanbanState
  width: number
  height: number
  isFocused: boolean
  bindings: KeybindingMap
  onCreateBoard: (name: string) => Promise<void>
  onSwitchBoard: (id: string) => Promise<void>
  onCreateTask: (input: {
    text: string
    columnId: string
    priority: KanbanCardPriority
  }) => Promise<void>
  onUpdateTask: (
    taskId: string,
    patch: { text?: string; priority?: KanbanCardPriority; completed?: boolean }
  ) => Promise<void>
  onMoveTask: (taskId: string, targetColumnId: string) => Promise<void>
  onDeleteTask: (taskId: string) => Promise<void>
}

type PromptMode =
  | null
  | { kind: 'create-task'; columnId: string; value: string }
  | { kind: 'edit-task'; taskId: string; value: string }
  | { kind: 'create-board'; value: string }
  | { kind: 'filter'; value: string }
  | { kind: 'move-task'; card: KanbanCard; colIndex: number }
  | { kind: 'confirm-delete'; card: KanbanCard }

const PRIORITIES: Array<Exclude<KanbanCardPriority, null>> = ['low', 'medium', 'high']

function priorityColor(priority?: KanbanCardPriority): string {
  if (priority === 'high') return 'red'
  if (priority === 'medium') return 'yellow'
  return 'green'
}

export const KanbanView: React.FC<KanbanViewProps> = ({
  kanbanState,
  width,
  height,
  isFocused,
  bindings,
  onCreateBoard,
  onSwitchBoard,
  onCreateTask,
  onUpdateTask,
  onMoveTask,
  onDeleteTask
}) => {
  const [colIndex, setColIndex] = useState(0)
  const [cardIndex, setCardIndex] = useState(0)
  const [filterQuery, setFilterQuery] = useState('')
  const [prompt, setPrompt] = useState<PromptMode>(null)

  const activeBoard = useMemo(
    () =>
      kanbanState.workspaces.find((w) => w.id === kanbanState.activeWorkspaceId) ??
      kanbanState.workspaces[0],
    [kanbanState]
  )

  const columns = useMemo(() => activeBoard?.columns ?? [], [activeBoard])
  const clampedColIdx = Math.min(colIndex, Math.max(0, columns.length - 1))

  const filteredColumns = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return columns
    return columns.map((col) => ({
      ...col,
      cards: col.cards.filter(
        (c) =>
          c.text.toLowerCase().includes(q) ||
          (c.description ?? '').toLowerCase().includes(q) ||
          (c.priority ?? 'low').toLowerCase().includes(q)
      )
    }))
  }, [columns, filterQuery])

  const activeColumn = filteredColumns[clampedColIdx]
  const activeCards = activeColumn?.cards ?? []
  const clampedCardIdx = Math.min(cardIndex, Math.max(0, activeCards.length - 1))
  const selectedCard = activeCards[clampedCardIdx]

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
            const id = prompt.card.id
            setPrompt(null)
            void onDeleteTask(id)
          } else if (input.toLowerCase() === 'n') {
            setPrompt(null)
          }
          return
        }
        if (prompt.kind === 'move-task') {
          if (key.leftArrow || input === 'h') {
            setPrompt({
              ...prompt,
              colIndex: Math.max(0, prompt.colIndex - 1)
            })
            return
          }
          if (key.rightArrow || input === 'l') {
            setPrompt({
              ...prompt,
              colIndex: Math.min(columns.length - 1, prompt.colIndex + 1)
            })
            return
          }
          if (key.return) {
            const targetCol = columns[prompt.colIndex]
            const cardId = prompt.card.id
            setPrompt(null)
            if (targetCol) {
              setColIndex(prompt.colIndex)
              void onMoveTask(cardId, targetCol.id)
            }
          }
          return
        }
        if (key.return) {
          const val = prompt.value.trim()
          if (prompt.kind === 'filter') {
            setFilterQuery(val)
            setPrompt(null)
            return
          }
          if (prompt.kind === 'create-task') {
            const columnId = prompt.columnId
            setPrompt(null)
            if (val) void onCreateTask({ text: val, columnId, priority: 'low' })
          } else if (prompt.kind === 'edit-task') {
            const taskId = prompt.taskId
            setPrompt(null)
            if (val) void onUpdateTask(taskId, { text: val })
          } else if (prompt.kind === 'create-board') {
            setPrompt(null)
            if (val) void onCreateBoard(val)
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

      if (matchesAction(bindings, 'search', input, key)) {
        setPrompt({ kind: 'filter', value: filterQuery })
        return
      }

      if (matchesAction(bindings, 'cycleBoardNext', input, key)) {
        const idx = kanbanState.workspaces.findIndex((w) => w.id === activeBoard?.id)
        if (kanbanState.workspaces.length > 1) {
          const next = kanbanState.workspaces[(idx + 1) % kanbanState.workspaces.length]
          setColIndex(0)
          setCardIndex(0)
          void onSwitchBoard(next.id)
        }
        return
      }

      if (matchesAction(bindings, 'cycleBoardPrev', input, key)) {
        const idx = kanbanState.workspaces.findIndex((w) => w.id === activeBoard?.id)
        if (kanbanState.workspaces.length > 1) {
          const prevIdx =
            (idx - 1 + kanbanState.workspaces.length) % kanbanState.workspaces.length
          setColIndex(0)
          setCardIndex(0)
          void onSwitchBoard(kanbanState.workspaces[prevIdx].id)
        }
        return
      }

      if (matchesAction(bindings, 'navLeft', input, key)) {
        setColIndex(Math.max(0, clampedColIdx - 1))
        setCardIndex(0)
        return
      }

      if (matchesAction(bindings, 'navRight', input, key)) {
        setColIndex(Math.min(Math.max(0, columns.length - 1), clampedColIdx + 1))
        setCardIndex(0)
        return
      }

      if (matchesAction(bindings, 'navDown', input, key)) {
        setCardIndex(Math.min(clampedCardIdx + 1, Math.max(0, activeCards.length - 1)))
        return
      }

      if (matchesAction(bindings, 'navUp', input, key)) {
        setCardIndex(Math.max(0, clampedCardIdx - 1))
        return
      }

      if (matchesAction(bindings, 'create', input, key) && activeColumn) {
        setPrompt({ kind: 'create-task', columnId: activeColumn.id, value: '' })
        return
      }

      if (input === 'b') {
        setPrompt({ kind: 'create-board', value: '' })
        return
      }

      if (matchesAction(bindings, 'edit', input, key) && selectedCard) {
        setPrompt({ kind: 'edit-task', taskId: selectedCard.id, value: selectedCard.text })
        return
      }

      if (matchesAction(bindings, 'move', input, key) && selectedCard) {
        setPrompt({ kind: 'move-task', card: selectedCard, colIndex: clampedColIdx })
        return
      }

      if (input === 'p' && selectedCard) {
        const cur = (selectedCard.priority ?? 'low') as Exclude<KanbanCardPriority, null>
        const nextPriority = PRIORITIES[(PRIORITIES.indexOf(cur) + 1) % PRIORITIES.length]
        void onUpdateTask(selectedCard.id, { priority: nextPriority })
        return
      }

      if (input === ' ' && selectedCard) {
        void onUpdateTask(selectedCard.id, { completed: !selectedCard.completed })
        return
      }

      if (matchesAction(bindings, 'delete', input, key) && selectedCard) {
        setPrompt({ kind: 'confirm-delete', card: selectedCard })
      }
    },
    { isActive: isFocused }
  )

  const maxVisibleCols = width < 70 ? 1 : width < 105 ? 2 : 3
  const windowStart = Math.max(
    0,
    Math.min(clampedColIdx - Math.floor(maxVisibleCols / 2), Math.max(0, columns.length - maxVisibleCols))
  )
  const visibleColumns = filteredColumns.slice(windowStart, windowStart + maxVisibleCols)
  const colWidth = Math.max(22, Math.floor(width / Math.max(1, visibleColumns.length)))
  const maxCardsPerCol = Math.max(3, Math.floor((height - 8) / 3))
  const activeBoardIdx = Math.max(
    0,
    kanbanState.workspaces.findIndex((w) => w.id === activeBoard?.id)
  )

  return (
    <Box flexDirection="column" height={height} width={width}>
      <Box justifyContent="space-between" paddingX={1}>
        <Box>
          <Text bold color="cyan">
            ◆ {activeBoard?.name ?? 'Default'}
          </Text>
          <Text dimColor>
            {'  '}({activeBoardIdx + 1}/{Math.max(1, kanbanState.workspaces.length)} · [/] switch · b: new board)
          </Text>
        </Box>
        <Text dimColor>
          {filterQuery ? `Filter: "${filterQuery}" (/ to clear)` : 'n:task e:edit m:move p:priority d:del'}
        </Text>
      </Box>

      {prompt && (
        <Box borderStyle="round" borderColor="yellow" paddingX={1}>
          {prompt.kind === 'create-task' && (
            <Text color="yellow">New task in {activeColumn?.title}: {prompt.value}▍</Text>
          )}
          {prompt.kind === 'edit-task' && (
            <Text color="yellow">Edit task title: {prompt.value}▍</Text>
          )}
          {prompt.kind === 'create-board' && (
            <Text color="yellow">New board name: {prompt.value}▍</Text>
          )}
          {prompt.kind === 'filter' && (
            <Text color="yellow">Filter tasks (empty to clear): {prompt.value}▍</Text>
          )}
          {prompt.kind === 'confirm-delete' && (
            <Text color="red">Delete task "{prompt.card.text}"? [y/N]</Text>
          )}
          {prompt.kind === 'move-task' && (
            <Text color="cyan">
              Move "{prompt.card.text}" to column (h/l + Enter):{' '}
              <Text bold color="yellow">
                {columns[prompt.colIndex]?.title}
              </Text>
            </Text>
          )}
        </Box>
      )}

      <Box flexDirection="row" flexGrow={1}>
        {visibleColumns.map((col) => {
          const isCurrentCol = col.id === activeColumn?.id
          const cardsSlice = col.cards.slice(0, maxCardsPerCol)
          const hiddenCount = Math.max(0, col.cards.length - cardsSlice.length)
          return (
            <Box
              key={col.id}
              flexDirection="column"
              width={colWidth}
              borderStyle="round"
              borderColor={isCurrentCol ? 'cyan' : 'gray'}
              paddingX={1}
            >
              <Box justifyContent="space-between">
                <Text bold color={isCurrentCol ? 'cyan' : 'white'}>
                  {col.title}
                </Text>
                <Text dimColor>{col.cards.length}</Text>
              </Box>
              <Box flexDirection="column" marginTop={1}>
                {cardsSlice.length === 0 ? (
                  <Text dimColor>(empty)</Text>
                ) : (
                  cardsSlice.map((card, cIdx) => {
                    const isSelected = isCurrentCol && cIdx === clampedCardIdx
                    const badge = card.completed ? '✓' : '○'
                    const titleText = `${badge} ${card.text}`
                    const clipped =
                      titleText.length > colWidth - 6
                        ? `${titleText.slice(0, colWidth - 7)}…`
                        : titleText
                    return (
                      <Box key={card.id} flexDirection="column" marginBottom={0}>
                        <Text
                          color={isSelected ? 'black' : card.completed ? 'gray' : undefined}
                          backgroundColor={isSelected ? 'cyan' : undefined}
                          bold={isSelected}
                        >
                          {isSelected ? '▸ ' : '  '}
                          {clipped}
                        </Text>
                        <Text color={priorityColor(card.priority)} dimColor={!isSelected}>
                          {'    '}• {card.priority ?? 'low'}
                          {card.todos?.length
                            ? ` (${card.todos.filter((t) => t.completed).length}/${card.todos.length})`
                            : ''}
                        </Text>
                      </Box>
                    )
                  })
                )}
                {hiddenCount > 0 && (
                  <Text dimColor>{'  '}+{hiddenCount} more</Text>
                )}
              </Box>
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
