import {
  createKanbanCard,
  createKanbanColumn,
  createKanbanWorkspace,
  isKanbanCardPriority,
  KanbanCard,
  KanbanCardPriority,
  KanbanColumn,
  KanbanState,
  KanbanTodo,
  KanbanWorkspace,
  normalizeKanbanState
} from '../domain/board'
import { NotFoundError, ValidationError } from '../domain/errors'
import { WritrEventBus } from '../events/event-bus'
import { BoardRepository } from '../repositories/contracts'

export interface TaskWithLocation {
  workspaceId: string
  workspaceName: string
  columnId: string
  columnTitle: string
  card: KanbanCard
}

export class BoardsService {
  constructor(
    private readonly repo: BoardRepository,
    private readonly getVaultRoot: () => string,
    private readonly bus: WritrEventBus = new WritrEventBus()
  ) {}

  async getState(): Promise<KanbanState> {
    return this.repo.load(this.getVaultRoot())
  }

  async saveState(state: KanbanState): Promise<KanbanState> {
    const vaultRoot = this.getVaultRoot()
    const saved = await this.repo.save(vaultRoot, state)
    this.bus.emit('board:updated', { vaultRoot })
    return saved
  }

  async importLegacyState(legacyState: unknown): Promise<{ migrated: boolean; state: KanbanState }> {
    const vaultRoot = this.getVaultRoot()
    if (await this.repo.exists(vaultRoot)) {
      return { migrated: false, state: await this.repo.load(vaultRoot) }
    }
    const normalized = normalizeKanbanState(legacyState)
    const saved = await this.repo.save(vaultRoot, normalized)
    return { migrated: true, state: saved }
  }

  async listBoards(): Promise<{ activeWorkspaceId: string; workspaces: KanbanWorkspace[] }> {
    const state = await this.getState()
    return {
      activeWorkspaceId: state.activeWorkspaceId,
      workspaces: state.workspaces
    }
  }

  async createBoard(name: string): Promise<KanbanWorkspace> {
    const trimmed = name.trim()
    if (!trimmed) {
      throw new ValidationError('Board name cannot be empty')
    }
    const state = await this.getState()
    const workspace = createKanbanWorkspace(trimmed)
    const next: KanbanState = {
      activeWorkspaceId: workspace.id,
      workspaces: [...state.workspaces, workspace]
    }
    await this.saveState(next)
    return workspace
  }

  async switchBoard(idOrName: string): Promise<KanbanWorkspace> {
    const state = await this.getState()
    const board = this.findWorkspace(state, idOrName)
    await this.saveState({ ...state, activeWorkspaceId: board.id })
    return board
  }

  async deleteBoard(idOrName: string): Promise<boolean> {
    const state = await this.getState()
    if (state.workspaces.length <= 1) {
      throw new ValidationError('Cannot delete the last remaining board')
    }
    const board = this.findWorkspace(state, idOrName)
    const nextWorkspaces = state.workspaces.filter((w) => w.id !== board.id)
    const nextActiveId =
      state.activeWorkspaceId === board.id ? nextWorkspaces[0].id : state.activeWorkspaceId
    await this.saveState({ activeWorkspaceId: nextActiveId, workspaces: nextWorkspaces })
    return true
  }

  async addColumn(title: string, boardIdOrName?: string): Promise<KanbanColumn> {
    const trimmed = title.trim()
    if (!trimmed) {
      throw new ValidationError('Column title cannot be empty')
    }
    const state = await this.getState()
    const board = boardIdOrName
      ? this.findWorkspace(state, boardIdOrName)
      : this.getActiveWorkspace(state)
    const column = createKanbanColumn(trimmed)

    const next: KanbanState = {
      ...state,
      workspaces: state.workspaces.map((w) =>
        w.id === board.id ? { ...w, columns: [...w.columns, column] } : w
      )
    }
    await this.saveState(next)
    return column
  }

  async renameColumn(
    columnIdOrTitle: string,
    newTitle: string,
    boardIdOrName?: string
  ): Promise<KanbanColumn> {
    const trimmed = newTitle.trim()
    if (!trimmed) {
      throw new ValidationError('Column title cannot be empty')
    }
    const state = await this.getState()
    const board = boardIdOrName
      ? this.findWorkspace(state, boardIdOrName)
      : this.getActiveWorkspace(state)
    const col = this.findColumn(board, columnIdOrTitle)

    const updatedCol = { ...col, title: trimmed }
    const next: KanbanState = {
      ...state,
      workspaces: state.workspaces.map((w) =>
        w.id === board.id
          ? { ...w, columns: w.columns.map((c) => (c.id === col.id ? updatedCol : c)) }
          : w
      )
    }
    await this.saveState(next)
    return updatedCol
  }

  async deleteColumn(columnIdOrTitle: string, boardIdOrName?: string): Promise<boolean> {
    const state = await this.getState()
    const board = boardIdOrName
      ? this.findWorkspace(state, boardIdOrName)
      : this.getActiveWorkspace(state)
    const col = this.findColumn(board, columnIdOrTitle)

    const next: KanbanState = {
      ...state,
      workspaces: state.workspaces.map((w) =>
        w.id === board.id
          ? { ...w, columns: w.columns.filter((c) => c.id !== col.id) }
          : w
      )
    }
    await this.saveState(next)
    return true
  }

  async listTasks(options?: {
    boardIdOrName?: string
    columnIdOrTitle?: string
    query?: string
  }): Promise<TaskWithLocation[]> {
    const state = await this.getState()
    const targetBoards = options?.boardIdOrName
      ? [this.findWorkspace(state, options.boardIdOrName)]
      : state.workspaces

    const q = options?.query?.trim().toLowerCase()
    const colFilter = options?.columnIdOrTitle?.trim().toLowerCase()

    const results: TaskWithLocation[] = []
    for (const board of targetBoards) {
      for (const col of board.columns) {
        if (
          colFilter &&
          col.id.toLowerCase() !== colFilter &&
          col.title.toLowerCase() !== colFilter
        ) {
          continue
        }
        for (const card of col.cards) {
          if (
            q &&
            !card.text.toLowerCase().includes(q) &&
            !(card.description ?? '').toLowerCase().includes(q)
          ) {
            continue
          }
          results.push({
            workspaceId: board.id,
            workspaceName: board.name,
            columnId: col.id,
            columnTitle: col.title,
            card
          })
        }
      }
    }
    return results
  }

  async createTask(input: {
    text: string
    boardIdOrName?: string
    columnIdOrTitle?: string
    description?: string
    priority?: KanbanCardPriority
    todos?: KanbanTodo[]
  }): Promise<TaskWithLocation> {
    const text = input.text.trim()
    if (!text) {
      throw new ValidationError('Task title cannot be empty')
    }
    if (input.priority !== undefined && input.priority !== null && !isKanbanCardPriority(input.priority)) {
      throw new ValidationError(`Invalid priority: ${String(input.priority)}`)
    }

    const state = await this.getState()
    const board = input.boardIdOrName
      ? this.findWorkspace(state, input.boardIdOrName)
      : this.getActiveWorkspace(state)
    const column = input.columnIdOrTitle
      ? this.findColumn(board, input.columnIdOrTitle)
      : board.columns[0]

    if (!column) {
      throw new ValidationError(`Board "${board.name}" has no columns`)
    }

    const card = createKanbanCard(text, {
      description: input.description?.trim() ?? '',
      priority: input.priority ?? 'low',
      todos: input.todos ?? []
    })

    const next: KanbanState = {
      ...state,
      workspaces: state.workspaces.map((w) =>
        w.id === board.id
          ? {
              ...w,
              columns: w.columns.map((c) =>
                c.id === column.id ? { ...c, cards: [...c.cards, card] } : c
              )
            }
          : w
      )
    }

    await this.saveState(next)
    return {
      workspaceId: board.id,
      workspaceName: board.name,
      columnId: column.id,
      columnTitle: column.title,
      card
    }
  }

  async updateTask(
    taskId: string,
    patch: {
      text?: string
      description?: string
      priority?: KanbanCardPriority
      completed?: boolean
      todos?: KanbanTodo[]
    }
  ): Promise<TaskWithLocation> {
    const state = await this.getState()
    const loc = this.findTask(state, taskId)

    if (
      patch.priority !== undefined &&
      patch.priority !== null &&
      !isKanbanCardPriority(patch.priority)
    ) {
      throw new ValidationError(`Invalid priority: ${String(patch.priority)}`)
    }

    const updatedCard: KanbanCard = {
      ...loc.card,
      ...(patch.text !== undefined ? { text: patch.text.trim() } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      ...(patch.completed !== undefined ? { completed: patch.completed } : {}),
      ...(patch.todos !== undefined ? { todos: patch.todos } : {})
    }

    if (!updatedCard.text) {
      throw new ValidationError('Task title cannot be empty')
    }

    const next: KanbanState = {
      ...state,
      workspaces: state.workspaces.map((w) =>
        w.id === loc.workspaceId
          ? {
              ...w,
              columns: w.columns.map((c) =>
                c.id === loc.columnId
                  ? {
                      ...c,
                      cards: c.cards.map((card) => (card.id === loc.card.id ? updatedCard : card))
                    }
                  : c
              )
            }
          : w
      )
    }

    await this.saveState(next)
    return { ...loc, card: updatedCard }
  }

  async moveTask(
    taskId: string,
    targetColumnIdOrTitle: string,
    position?: number
  ): Promise<TaskWithLocation> {
    const state = await this.getState()
    const loc = this.findTask(state, taskId)
    const board = state.workspaces.find((w) => w.id === loc.workspaceId)!
    const targetColumn = this.findColumn(board, targetColumnIdOrTitle)

    const next: KanbanState = {
      ...state,
      workspaces: state.workspaces.map((w) => {
        if (w.id !== board.id) return w
        const columnsWithoutCard = w.columns.map((c) =>
          c.id === loc.columnId
            ? { ...c, cards: c.cards.filter((card) => card.id !== loc.card.id) }
            : c
        )
        return {
          ...w,
          columns: columnsWithoutCard.map((c) => {
            if (c.id !== targetColumn.id) return c
            const nextCards = [...c.cards]
            const insertAt =
              position !== undefined && position >= 0
                ? Math.min(position, nextCards.length)
                : nextCards.length
            nextCards.splice(insertAt, 0, loc.card)
            return { ...c, cards: nextCards }
          })
        }
      })
    }

    await this.saveState(next)
    return {
      workspaceId: board.id,
      workspaceName: board.name,
      columnId: targetColumn.id,
      columnTitle: targetColumn.title,
      card: loc.card
    }
  }

  async deleteTask(taskId: string): Promise<boolean> {
    const state = await this.getState()
    const loc = this.findTask(state, taskId)

    const next: KanbanState = {
      ...state,
      workspaces: state.workspaces.map((w) =>
        w.id === loc.workspaceId
          ? {
              ...w,
              columns: w.columns.map((c) =>
                c.id === loc.columnId
                  ? { ...c, cards: c.cards.filter((card) => card.id !== loc.card.id) }
                  : c
              )
            }
          : w
      )
    }

    await this.saveState(next)
    return true
  }

  private getActiveWorkspace(state: KanbanState): KanbanWorkspace {
    return (
      state.workspaces.find((w) => w.id === state.activeWorkspaceId) ?? state.workspaces[0]
    )
  }

  private findWorkspace(state: KanbanState, idOrName: string): KanbanWorkspace {
    const needle = idOrName.trim().toLowerCase()
    const match = state.workspaces.find(
      (w) => w.id.toLowerCase() === needle || w.name.toLowerCase() === needle
    )
    if (!match) {
      throw new NotFoundError(`Board "${idOrName}"`)
    }
    return match
  }

  private findColumn(workspace: KanbanWorkspace, idOrTitle: string): KanbanColumn {
    const needle = idOrTitle.trim().toLowerCase().replace(/\s+/g, '-')
    const rawNeedle = idOrTitle.trim().toLowerCase()
    const match = workspace.columns.find(
      (c) =>
        c.id.toLowerCase() === rawNeedle ||
        c.id.toLowerCase() === `col-${needle}` ||
        c.title.toLowerCase() === rawNeedle ||
        c.title.toLowerCase().replace(/\s+/g, '-') === needle
    )
    if (!match) {
      throw new NotFoundError(`Column "${idOrTitle}" in board "${workspace.name}"`)
    }
    return match
  }

  private findTask(state: KanbanState, taskIdOrPrefix: string): TaskWithLocation {
    const needle = taskIdOrPrefix.trim()
    for (const board of state.workspaces) {
      for (const col of board.columns) {
        const exact = col.cards.find((c) => c.id === needle)
        if (exact) {
          return {
            workspaceId: board.id,
            workspaceName: board.name,
            columnId: col.id,
            columnTitle: col.title,
            card: exact
          }
        }
      }
    }
    // Fallback: unique prefix match on id or exact title match
    const matches: TaskWithLocation[] = []
    for (const board of state.workspaces) {
      for (const col of board.columns) {
        for (const card of col.cards) {
          if (
            card.id.startsWith(needle) ||
            card.text.toLowerCase() === needle.toLowerCase()
          ) {
            matches.push({
              workspaceId: board.id,
              workspaceName: board.name,
              columnId: col.id,
              columnTitle: col.title,
              card
            })
          }
        }
      }
    }
    if (matches.length === 1) return matches[0]
    if (matches.length > 1) {
      throw new ValidationError(`Ambiguous task identifier "${taskIdOrPrefix}"`)
    }
    throw new NotFoundError(`Task "${taskIdOrPrefix}"`)
  }
}
