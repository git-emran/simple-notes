import type { Command } from '@commander-js/extra-typings'
import { ValidationError } from '@writr/core'
import { emit, withContext, type CliEnv } from '../context.js'
import { formatJson, formatTable } from '../formatters.js'
import { confirmAction } from '../prompt.js'

const joinArgs = (parts: string[] | undefined): string => (parts ?? []).join(' ').trim()

export function registerBoards(program: Command, env: CliEnv): void {
  const { io, theme } = env
  const boards = program.command('boards').alias('board').description('Manage Kanban boards')

  boards
    .command('list')
    .alias('ls')
    .description('List Kanban boards')
    .action(async (_o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const state = await ctx.boardsService.listBoards()
        if (g.json) return io.stdout(formatJson(state))
        if (state.workspaces.length === 0) return io.stdout(theme.dim('No boards found.'))
        io.stdout(
          formatTable(
            ['ACTIVE', 'ID', 'BOARD', 'COLUMNS', 'TASKS'],
            state.workspaces.map((b) => {
              const isActive = b.id === state.activeWorkspaceId
              return [
                isActive ? (theme.enabled ? theme.cyan('●') : '*') : '',
                theme.id(b.id),
                isActive && theme.enabled ? theme.bold(b.name) : b.name,
                theme.dim(b.columns.map((c) => `${c.title}(${c.cards.length})`).join(', ')),
                String(b.columns.reduce((sum, col) => sum + col.cards.length, 0))
              ]
            }),
            { theme, align: ['left', 'left', 'left', 'left', 'right'] }
          )
        )
      })
    )

  boards
    .command('create')
    .description('Create a board')
    .argument('<name...>')
    .action(async (name, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const created = await ctx.boardsService.createBoard(joinArgs(name))
        emit(
          env,
          g,
          created,
          theme.ok(`Created board "${created.name}" ${theme.dim(`(${created.id})`)}`)
        )
      })
    )

  boards
    .command('switch')
    .description('Switch the active board')
    .argument('<board...>', 'board id or name')
    .action(async (target, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const board = await ctx.boardsService.switchBoard(joinArgs(target))
        emit(
          env,
          g,
          board,
          theme.ok(`Switched active board to "${board.name}" ${theme.dim(`(${board.id})`)}`)
        )
      })
    )

  boards
    .command('delete')
    .description('Delete a board')
    .argument('<board...>', 'board id or name')
    .action(async (target, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const name = joinArgs(target)
        await confirmAction(env, g, `Delete board "${name}" and all its tasks?`)
        await ctx.boardsService.deleteBoard(name)
        emit(env, g, { deleted: true, board: name }, theme.ok(`Deleted board "${name}"`))
      })
    )

  boards
    .command('add-column')
    .description('Add a column to a board')
    .argument('<title...>')
    .option('-b, --board <board>', 'board id or name (default: active board)')
    .action(async (title, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const text = joinArgs(title)
        if (!text) throw new ValidationError('Usage: writr boards add-column <title> [--board <id>]')
        const col = await ctx.boardsService.addColumn(text, opts.board)
        emit(
          env,
          g,
          col,
          theme.ok(`Added column "${col.title}" ${theme.dim(`(${col.id})`)}`)
        )
      })
    )

  boards
    .command('rename-column')
    .description('Rename a column')
    .argument('<column>', 'column id or title')
    .argument('<new-title...>')
    .option('-b, --board <board>', 'board id or name (default: active board)')
    .action(async (column, newTitle, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const col = await ctx.boardsService.renameColumn(column, joinArgs(newTitle), opts.board)
        emit(
          env,
          g,
          col,
          theme.ok(`Renamed column to "${col.title}" ${theme.dim(`(${col.id})`)}`)
        )
      })
    )

  boards
    .command('delete-column')
    .description('Delete a column and the tasks in it')
    .argument('<column...>', 'column id or title')
    .option('-b, --board <board>', 'board id or name (default: active board)')
    .action(async (column, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const name = joinArgs(column)
        await confirmAction(env, g, `Delete column "${name}" and all its tasks?`)
        await ctx.boardsService.deleteColumn(name, opts.board)
        emit(env, g, { deleted: true, column: name }, theme.ok(`Deleted column "${name}"`))
      })
    )
}
