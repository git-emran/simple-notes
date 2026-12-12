import type { Command } from '@commander-js/extra-typings'
import type { KanbanCardPriority } from '@writr/core'
import { NotFoundError, ValidationError } from '@writr/core'
import { emit, withContext, type CliEnv } from '../context.js'
import { formatJson, formatTable } from '../formatters.js'

const joinArgs = (parts: string[] | undefined): string => (parts ?? []).join(' ').trim()

export function registerTasks(program: Command, env: CliEnv): void {
  const { io } = env
  const tasks = program.command('tasks').alias('task').description('Manage Kanban tasks')

  tasks
    .command('list')
    .alias('ls')
    .description('List tasks')
    .option('-b, --board <board>', 'board id or name')
    .option('-c, --column <column>', 'column id or title')
    .option('--query <text>', 'filter by text')
    .action(async (opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const list = await ctx.boardsService.listTasks({
          boardIdOrName: opts.board,
          columnIdOrTitle: opts.column,
          query: opts.query
        })
        if (g.json) return io.stdout(formatJson(list))
        if (list.length === 0) return io.stdout('No tasks found.')
        io.stdout(
          formatTable(
            ['ID', 'BOARD', 'COLUMN', 'PRIORITY', 'TITLE'],
            list.map((t) => [t.card.id, t.workspaceName, t.columnTitle, t.card.priority ?? 'low', t.card.text])
          )
        )
      })
    )

  tasks
    .command('show')
    .description('Show one task (id, unique id prefix or exact title)')
    .argument('<id...>')
    .action(async (id, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const needle = joinArgs(id)
        const all = await ctx.boardsService.listTasks()
        const exact = all.filter((t) => t.card.id === needle)
        const found = exact.length
          ? exact
          : all.filter((t) => t.card.id.startsWith(needle) || t.card.text.toLowerCase() === needle.toLowerCase())
        if (found.length === 0) throw new NotFoundError(`Task "${needle}"`)
        if (found.length > 1) throw new ValidationError(`Ambiguous task identifier "${needle}"`)
        const t = found[0]
        if (g.json) return io.stdout(formatJson(t))
        const lines = [
          `${t.card.text}  (${t.card.id})`,
          `board: ${t.workspaceName}   column: ${t.columnTitle}   priority: ${t.card.priority ?? 'low'}${t.card.completed ? '   [completed]' : ''}`
        ]
        if (t.card.description) lines.push('', t.card.description)
        for (const todo of t.card.todos ?? []) lines.push(`  [${todo.completed ? 'x' : ' '}] ${todo.text}`)
        io.stdout(lines.join('\n'))
      })
    )

  tasks
    .command('create')
    .description('Create a task')
    .argument('<title...>')
    .option('-b, --board <board>', 'board id or name')
    .option('-c, --column <column>', 'column id or title')
    .option('-p, --priority <priority>', 'low | medium | high')
    .option('-d, --description <text>', 'task description')
    .action(async (title, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const text = joinArgs(title)
        if (!text) throw new ValidationError('Usage: writr tasks create <title> [--board <id>] [--column <col>] [--priority low|medium|high]')
        const created = await ctx.boardsService.createTask({
          text,
          boardIdOrName: opts.board,
          columnIdOrTitle: opts.column,
          description: opts.description,
          priority: opts.priority as KanbanCardPriority | undefined
        })
        emit(env, g, created, `Created task "${created.card.text}" (${created.card.id}) in ${created.columnTitle}`)
      })
    )

  tasks
    .command('move')
    .description('Move a task to another column')
    .argument('<id>')
    .option('-c, --column <column>', 'target column id or title')
    .option('--position <n>', 'index within the column')
    .action(async (taskId, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        if (!opts.column) throw new ValidationError('Usage: writr tasks move <id> --column <col> [--position <n>]')
        const position = opts.position !== undefined ? Number.parseInt(opts.position, 10) : undefined
        const moved = await ctx.boardsService.moveTask(taskId, opts.column, position)
        emit(env, g, moved, `Moved task "${moved.card.text}" (${moved.card.id}) -> ${moved.columnTitle}`)
      })
    )

  tasks
    .command('update')
    .description('Update a task')
    .argument('<id>')
    .option('--title <text>', 'new title')
    .option('-d, --description <text>', 'new description')
    .option('-p, --priority <priority>', 'low | medium | high')
    .option('--complete', 'mark completed')
    .option('--incomplete', 'mark not completed')
    .action(async (taskId, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const updated = await ctx.boardsService.updateTask(taskId, {
          text: opts.title,
          description: opts.description,
          priority: opts.priority as KanbanCardPriority | undefined,
          completed: opts.complete ? true : opts.incomplete ? false : undefined
        })
        emit(env, g, updated, `Updated task "${updated.card.text}" (${updated.card.id})`)
      })
    )

  tasks
    .command('delete')
    .alias('rm')
    .description('Delete a task')
    .argument('<id>')
    .action(async (taskId, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        await ctx.boardsService.deleteTask(taskId)
        emit(env, g, { deleted: true, id: taskId }, `Deleted task ${taskId}`)
      })
    )
}
