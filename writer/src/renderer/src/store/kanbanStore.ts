import { atomWithStorage } from 'jotai/utils'
import {
  createDefaultKanbanState,
  createDefaultKanbanColumns,
  createKanbanCard,
  createKanbanColumn,
  createKanbanWorkspace,
  KANBAN_COLUMN_COLORS,
  normalizeKanbanState,
  pickNewKanbanColumnColor,
  stableKanbanColumnColor,
  type KanbanCard,
  type KanbanCardPriority,
  type KanbanColumn,
  type KanbanState,
  type KanbanTodo,
  type KanbanWorkspace
} from '@writr/core/domain'

export {
  createDefaultKanbanState,
  createDefaultKanbanColumns,
  createKanbanCard,
  createKanbanColumn,
  createKanbanWorkspace,
  KANBAN_COLUMN_COLORS,
  normalizeKanbanState,
  pickNewKanbanColumnColor,
  stableKanbanColumnColor,
  type KanbanCard,
  type KanbanCardPriority,
  type KanbanColumn,
  type KanbanState,
  type KanbanTodo,
  type KanbanWorkspace
}

const DEFAULT_KANBAN_STATE: KanbanState = createDefaultKanbanState()

export const kanbanStateAtom = atomWithStorage<KanbanState>(
  'writr-kanban-state',
  DEFAULT_KANBAN_STATE
)
