import fs from 'node:fs'
import path from 'node:path'
import {
  ConflictError,
  createWritrContext,
  flattenFileNodes,
  getTitleFromFileName,
  NotFoundError,
  PathOutsideRootError,
  ValidationError,
  WritrContext,
  type KanbanCardPriority,
  type NoteStatus
} from '@writr/core'
import { runExternalEditorOnFile } from '../tui/editor.js'
import { WRITR_VERSION } from '../version.js'
import {
  defaultOutputWriter,
  formatJson,
  formatTable,
  formatTimestamp,
  type OutputWriter
} from './formatters.js'
import { getBooleanFlag, getStringFlag, parseArgv } from './parse-args.js'

export const CLI_VERSION = WRITR_VERSION

export interface CliRuntimeOptions {
  io?: OutputWriter
  configDir?: string
  defaultRootDir?: string
  vaultOverride?: string
  stdinText?: string
  isStdinTTY?: boolean
  launchTui?: (options: { configDir?: string; vaultOverride?: string }) => Promise<number>
}

export const EXIT_CODES = {
  OK: 0,
  ERROR: 1,
  USAGE_OR_VALIDATION: 2,
  NOT_FOUND: 3,
  CONFLICT: 4,
  FORBIDDEN_PATH: 5
} as const

export const HELP_TEXT = `writr — Terminal CLI & TUI for Writer (Simple Notes)

Usage:
  writr                               Launch interactive TUI (in a TTY)
  writr tui                           Launch interactive TUI explicitly
  writr <resource> <action> [args]    Run non-interactive CLI command

Resources:
  notes list                          List notes in active workspace
  notes create <title>                Create note (--dir, --content, or stdin)
  notes show <id>                     Print note markdown & metadata
  notes edit <id>                     Edit note (--content, stdin, or $EDITOR)
  notes delete <id>                   Delete a note
  notes search <query>                Full-text & metadata search (--status, --tag)
  notes daily                         Open or create today's Daily Note
  notes status <id> [status|clear]    Get or set status (active, "on hold", completed, dropped)
  notes tag <id> [tag|clear]          Get or set note tag

  boards list                         List Kanban boards/workspaces
  boards create <name>                Create a Kanban board
  boards switch <board>               Switch active Kanban board
  boards delete <board>               Delete a Kanban board
  boards add-column <title>           Add column to board (--board)

  tasks list                          List Kanban tasks (--board, --column, --query)
  tasks create <title>                Create task (--board, --column, --priority, --description)
  tasks move <id> --column <col>      Move task to another column (--position)
  tasks update <id>                   Update task (--title, --description, --priority, --complete)
  tasks delete <id>                   Delete a task

  workspace list                      List configured note vaults/workspaces
  workspace current                   Show active vault path
  workspace add <name> <path>         Register a named workspace vault
  workspace switch <name|path>        Switch active vault workspace (or "default")
  workspace remove <name>             Remove a saved workspace registration

Global options:
  --json                              Machine-readable JSON output
  --vault, -V <path>                  Override active vault path
  --help, -h                          Show this help message
  --version, -v                       Show version
`

async function readNonTtyStdin(forceRead = false): Promise<string | undefined> {
  if (process.stdin.isTTY) return undefined

  let isReadableFd = forceRead
  if (!isReadableFd) {
    try {
      const stat = fs.fstatSync(0)
      isReadableFd = stat.isFile() || stat.isFIFO()
    } catch {
      isReadableFd = false
    }
  }
  if (!isReadableFd) return undefined

  return new Promise<string | undefined>((resolve) => {
    const chunks: Buffer[] = []
    let hasData = false
    let settled = false

    const finish = (text?: string) => {
      if (settled) return
      settled = true
      clearTimeout(idleTimer)
      process.stdin.off('data', onData)
      process.stdin.off('end', onEnd)
      process.stdin.off('error', onError)
      process.stdin.pause()
      resolve(text)
    }

    const onData = (chunk: string | Buffer) => {
      hasData = true
      clearTimeout(idleTimer)
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }

    const onEnd = () => {
      const text = Buffer.concat(chunks).toString('utf8')
      finish(text.length > 0 ? text : undefined)
    }

    const onError = () => finish(undefined)

    // If no EOF or data arrives promptly on an idle open pipe (e.g. test runners / subshells),
    // avoid hanging forever unless --stdin was explicitly passed.
    const idleTimer = setTimeout(() => {
      if (!hasData && !forceRead) {
        finish(undefined)
      }
    }, 25)

    process.stdin.on('data', onData)
    process.stdin.once('end', onEnd)
    process.stdin.once('error', onError)
    process.stdin.resume()
  })
}

function mapErrorToExitCode(error: unknown): number {
  if (error instanceof PathOutsideRootError) return EXIT_CODES.FORBIDDEN_PATH
  if (error instanceof ConflictError) return EXIT_CODES.CONFLICT
  if (error instanceof NotFoundError) return EXIT_CODES.NOT_FOUND
  if (error instanceof ValidationError) return EXIT_CODES.USAGE_OR_VALIDATION
  return EXIT_CODES.ERROR
}

export async function runCli(argv: string[], runtime: CliRuntimeOptions = {}): Promise<number> {
  const io = runtime.io ?? defaultOutputWriter()
  const { positionals, flags } = parseArgv(argv)
  const json = getBooleanFlag(flags, 'json')
  const help = getBooleanFlag(flags, 'help')
  const version = getBooleanFlag(flags, 'version')
  const vaultFlag = getStringFlag(flags, 'vault') ?? runtime.vaultOverride

  if (version) {
    io.stdout(json ? formatJson({ version: CLI_VERSION }) : CLI_VERSION)
    return EXIT_CODES.OK
  }

  if (help) {
    io.stdout(json ? formatJson({ help: HELP_TEXT }) : HELP_TEXT.trimEnd())
    return EXIT_CODES.OK
  }

  const [resource, action, ...rest] = positionals

  if (!resource || resource === 'tui') {
    const canLaunchTui = runtime.launchTui && (runtime.isStdinTTY ?? Boolean(process.stdin.isTTY))
    if (resource === 'tui' && runtime.launchTui) {
      return runtime.launchTui({ configDir: runtime.configDir, vaultOverride: vaultFlag })
    }
    if (!resource && canLaunchTui && io.isTTY) {
      return runtime.launchTui!({ configDir: runtime.configDir, vaultOverride: vaultFlag })
    }
    if (!resource) {
      io.stdout(json ? formatJson({ help: HELP_TEXT }) : HELP_TEXT.trimEnd())
      return EXIT_CODES.OK
    }
    io.stderr('TUI mode requires an interactive terminal (TTY). Run `writr --help` for CLI commands.')
    return EXIT_CODES.USAGE_OR_VALIDATION
  }

  let ctx: WritrContext | null = null
  try {
    ctx = await createWritrContext({
      configDir: runtime.configDir,
      defaultRootDir: runtime.defaultRootDir,
      vaultOverride: vaultFlag,
      enableWatcher: false
    })

    const code = await dispatchCommand(ctx, resource, action, rest, flags, json, io, runtime)
    return code
  } catch (error) {
    const code = mapErrorToExitCode(error)
    const msg = error instanceof Error ? error.message : String(error)
    if (json) {
      io.stderr(formatJson({ error: msg, code: error instanceof Error ? error.name : 'Error' }))
    } else {
      io.stderr(`Error: ${msg}`)
    }
    return code
  } finally {
    ctx?.close()
  }
}

async function dispatchCommand(
  ctx: WritrContext,
  resource: string,
  action: string | undefined,
  rest: string[],
  flags: Record<string, string | boolean>,
  json: boolean,
  io: OutputWriter,
  runtime: CliRuntimeOptions
): Promise<number> {
  switch (resource) {
    case 'notes':
    case 'note':
      return handleNotesCommand(ctx, action, rest, flags, json, io, runtime)
    case 'boards':
    case 'board':
      return handleBoardsCommand(ctx, action, rest, flags, json, io)
    case 'tasks':
    case 'task':
      return handleTasksCommand(ctx, action, rest, flags, json, io)
    case 'workspace':
    case 'workspaces':
      return handleWorkspaceCommand(ctx, action, rest, json, io)
    default:
      throw new ValidationError(`Unknown command "${resource}". Run "writr --help" for usage.`)
  }
}

async function handleNotesCommand(
  ctx: WritrContext,
  action: string | undefined,
  rest: string[],
  flags: Record<string, string | boolean>,
  json: boolean,
  io: OutputWriter,
  runtime: CliRuntimeOptions
): Promise<number> {
  const rootDir = ctx.notesService.getRootDir()

  switch (action) {
    case 'list':
    case 'ls': {
      const [tree, meta] = await Promise.all([
        ctx.notesService.getFileTree(),
        ctx.notesService.getMetadata()
      ])
      const files = flattenFileNodes(tree)
      const items = files.map((file) => {
        const rel = path.relative(rootDir, file.path).replace(/\\/g, '/')
        return {
          title: getTitleFromFileName(file.name),
          path: file.path,
          relativePath: rel,
          lastEditTime: file.lastEditTime ?? null,
          status: meta.statuses[rel] ?? null,
          tag: meta.tags[rel] ?? null,
          pinned: meta.pinned.includes(rel)
        }
      })

      if (json) {
        io.stdout(formatJson(items))
        return EXIT_CODES.OK
      }
      if (items.length === 0) {
        io.stdout(`No notes found in ${rootDir}`)
        return EXIT_CODES.OK
      }
      io.stdout(
        formatTable(
          ['NOTE', 'STATUS', 'TAG', 'UPDATED'],
          items.map((item) => [
            item.relativePath,
            item.status ?? '-',
            item.tag ?? '-',
            formatTimestamp(item.lastEditTime ?? undefined)
          ])
        )
      )
      return EXIT_CODES.OK
    }

    case 'create':
    case 'new': {
      const name = rest.join(' ').trim() || undefined
      const dir = getStringFlag(flags, 'dir')
      const wantStdin = getBooleanFlag(flags, 'stdin')
      let content = getStringFlag(flags, 'content')
      if (content === '-') {
        content = runtime.stdinText ?? (await readNonTtyStdin(true)) ?? ''
      } else if (content === undefined) {
        if (runtime.stdinText !== undefined) {
          content = runtime.stdinText
        } else if (wantStdin) {
          content = (await readNonTtyStdin(true)) ?? ''
        } else if (!('io' in runtime)) {
          content = (await readNonTtyStdin(false)) ?? (name ? `# ${name}\n\n` : '')
        } else {
          content = name ? `# ${name}\n\n` : ''
        }
      }
      const created = await ctx.notesService.createNote({
        parentDir: dir,
        name,
        content
      })
      if (json) {
        io.stdout(formatJson(created))
      } else {
        io.stdout(`Created ${created.relativePath} (${created.path})`)
      }
      return EXIT_CODES.OK
    }

    case 'show':
    case 'read': {
      const target = rest.join(' ').trim()
      if (!target) throw new ValidationError('Usage: writr notes show <id-or-path>')
      const doc = await ctx.notesService.getNote(target)
      const meta = await ctx.notesService.getMetadata()
      const payload = {
        ...doc,
        status: meta.statuses[doc.relativePath] ?? null,
        tag: meta.tags[doc.relativePath] ?? null,
        pinned: meta.pinned.includes(doc.relativePath)
      }
      if (json) {
        io.stdout(formatJson(payload))
      } else if (!io.isTTY) {
        io.stdout(doc.content)
      } else {
        const metaParts = [
          `# ${doc.relativePath}`,
          payload.status ? `status=${payload.status}` : null,
          payload.tag ? `tag=${payload.tag}` : null
        ]
          .filter(Boolean)
          .join('  ')
        io.stdout(`${metaParts}\n${'─'.repeat(40)}\n${doc.content}`)
      }
      return EXIT_CODES.OK
    }

    case 'edit': {
      const target = rest.join(' ').trim()
      if (!target) throw new ValidationError('Usage: writr notes edit <id-or-path>')
      const doc = await ctx.notesService.getNote(target)
      const wantStdin = getBooleanFlag(flags, 'stdin')
      let nextContent = getStringFlag(flags, 'content')
      if (nextContent === '-') {
        nextContent = runtime.stdinText ?? (await readNonTtyStdin(true))
      } else if (nextContent === undefined) {
        if (runtime.stdinText !== undefined) {
          nextContent = runtime.stdinText
        } else if (wantStdin) {
          nextContent = await readNonTtyStdin(true)
        } else if (!('io' in runtime)) {
          nextContent = await readNonTtyStdin(false)
        }
      }

      if (nextContent !== undefined) {
        const saved = await ctx.notesService.saveNote({
          path: doc.path,
          content: nextContent,
          expectedMtimeMs: doc.lastEditTime
        })
        if (json) {
          io.stdout(formatJson({ path: saved.path, lastEditTime: saved.lastEditTime, updated: true }))
        } else {
          io.stdout(`Updated ${doc.relativePath}`)
        }
        return EXIT_CODES.OK
      }

      const canPromptEditor = runtime.isStdinTTY ?? Boolean(process.stdin.isTTY)
      if (!canPromptEditor) {
        throw new ValidationError(
          'Non-interactive mode requires --content <text> or piped stdin for `writr notes edit`.'
        )
      }

      const editorRes = await runExternalEditorOnFile(doc.path)
      if (editorRes.error) {
        throw new Error(editorRes.error)
      }
      if (json) {
        io.stdout(formatJson({ path: doc.path, saved: editorRes.saved, unchanged: editorRes.unchanged }))
      } else {
        io.stdout(editorRes.unchanged ? `No changes made to ${doc.relativePath}` : `Saved ${doc.relativePath}`)
      }
      return EXIT_CODES.OK
    }

    case 'delete':
    case 'rm': {
      const target = rest.join(' ').trim()
      if (!target) throw new ValidationError('Usage: writr notes delete <id-or-path>')
      const deleted = await ctx.notesService.deletePath(target, { permanent: true })
      if (!deleted) throw new NotFoundError(`Note "${target}"`)
      if (json) {
        io.stdout(formatJson({ deleted: true, target }))
      } else {
        io.stdout(`Deleted ${target}`)
      }
      return EXIT_CODES.OK
    }

    case 'search': {
      const query = rest.join(' ').trim()
      const status = getStringFlag(flags, 'status')
      const tag = getStringFlag(flags, 'tag')
      if (!query && !status && !tag) {
        throw new ValidationError('Usage: writr notes search <query> [--status ...] [--tag ...]')
      }
      const matches = await ctx.searchService.searchNotes({ query, status, tag })
      if (json) {
        io.stdout(formatJson(matches))
        return EXIT_CODES.OK
      }
      if (matches.length === 0) {
        io.stdout('No matching notes.')
        return EXIT_CODES.OK
      }
      io.stdout(
        formatTable(
          ['NOTE', 'LINE', 'MATCH'],
          matches.map((m) => [
            m.relativePath,
            m.lineNumber ? String(m.lineNumber) : '-',
            m.snippet ?? m.firstLine ?? '-'
          ])
        )
      )
      return EXIT_CODES.OK
    }

    case 'daily': {
      const doc = await ctx.notesService.createDailyNote()
      if (json) {
        io.stdout(formatJson(doc))
      } else {
        io.stdout(`${doc.relativePath} (${doc.path})`)
      }
      return EXIT_CODES.OK
    }

    case 'status': {
      const target = rest[0]
      const value = rest[1]
      if (!target) throw new ValidationError('Usage: writr notes status <id-or-path> [status|clear]')
      const doc = await ctx.notesService.getNote(target)
      if (!value) {
        const meta = await ctx.notesService.getMetadata()
        const current = meta.statuses[doc.relativePath] ?? null
        io.stdout(json ? formatJson({ path: doc.relativePath, status: current }) : current ?? 'none')
        return EXIT_CODES.OK
      }
      const next = value === 'clear' ? '' : (value as NoteStatus)
      const meta = await ctx.notesService.setNoteStatus(doc.path, next)
      const updated = meta.statuses[doc.relativePath] ?? null
      io.stdout(
        json
          ? formatJson({ path: doc.relativePath, status: updated })
          : `Status for ${doc.relativePath}: ${updated ?? 'cleared'}`
      )
      return EXIT_CODES.OK
    }

    case 'tag': {
      const target = rest[0]
      const value = rest.slice(1).join(' ').trim()
      if (!target) throw new ValidationError('Usage: writr notes tag <id-or-path> [tag|clear]')
      const doc = await ctx.notesService.getNote(target)
      if (!value) {
        const meta = await ctx.notesService.getMetadata()
        const current = meta.tags[doc.relativePath] ?? null
        io.stdout(json ? formatJson({ path: doc.relativePath, tag: current }) : current ?? 'none')
        return EXIT_CODES.OK
      }
      const next = value === 'clear' ? null : value
      const meta = await ctx.notesService.setNoteTag(doc.path, next)
      const updated = meta.tags[doc.relativePath] ?? null
      io.stdout(
        json
          ? formatJson({ path: doc.relativePath, tag: updated })
          : `Tag for ${doc.relativePath}: ${updated ?? 'cleared'}`
      )
      return EXIT_CODES.OK
    }

    default:
      throw new ValidationError(
        `Unknown notes subcommand "${action ?? ''}". Expected: list, create, show, edit, delete, search, daily, status, tag`
      )
  }
}

async function handleBoardsCommand(
  ctx: WritrContext,
  action: string | undefined,
  rest: string[],
  flags: Record<string, string | boolean>,
  json: boolean,
  io: OutputWriter
): Promise<number> {
  switch (action) {
    case 'list':
    case 'ls': {
      const state = await ctx.boardsService.listBoards()
      if (json) {
        io.stdout(formatJson(state))
        return EXIT_CODES.OK
      }
      io.stdout(
        formatTable(
          ['ACTIVE', 'ID', 'BOARD', 'COLUMNS', 'TASKS'],
          state.workspaces.map((b) => {
            const taskCount = b.columns.reduce((sum, col) => sum + col.cards.length, 0)
            return [
              b.id === state.activeWorkspaceId ? '*' : '',
              b.id,
              b.name,
              b.columns.map((c) => `${c.title}(${c.cards.length})`).join(', '),
              String(taskCount)
            ]
          })
        )
      )
      return EXIT_CODES.OK
    }

    case 'create': {
      const name = rest.join(' ').trim()
      if (!name) throw new ValidationError('Usage: writr boards create <name>')
      const created = await ctx.boardsService.createBoard(name)
      io.stdout(json ? formatJson(created) : `Created board "${created.name}" (${created.id})`)
      return EXIT_CODES.OK
    }

    case 'switch': {
      const target = rest.join(' ').trim()
      if (!target) throw new ValidationError('Usage: writr boards switch <id-or-name>')
      const board = await ctx.boardsService.switchBoard(target)
      io.stdout(json ? formatJson(board) : `Switched active board to "${board.name}" (${board.id})`)
      return EXIT_CODES.OK
    }

    case 'delete': {
      const target = rest.join(' ').trim()
      if (!target) throw new ValidationError('Usage: writr boards delete <id-or-name>')
      await ctx.boardsService.deleteBoard(target)
      io.stdout(json ? formatJson({ deleted: true, board: target }) : `Deleted board "${target}"`)
      return EXIT_CODES.OK
    }

    case 'add-column': {
      const title = rest.join(' ').trim()
      if (!title) throw new ValidationError('Usage: writr boards add-column <title> [--board <id>]')
      const board = getStringFlag(flags, 'board')
      const col = await ctx.boardsService.addColumn(title, board)
      io.stdout(json ? formatJson(col) : `Added column "${col.title}" (${col.id})`)
      return EXIT_CODES.OK
    }

    default:
      throw new ValidationError(
        `Unknown boards subcommand "${action ?? ''}". Expected: list, create, switch, delete, add-column`
      )
  }
}

async function handleTasksCommand(
  ctx: WritrContext,
  action: string | undefined,
  rest: string[],
  flags: Record<string, string | boolean>,
  json: boolean,
  io: OutputWriter
): Promise<number> {
  switch (action) {
    case 'list':
    case 'ls': {
      const boardIdOrName = getStringFlag(flags, 'board')
      const columnIdOrTitle = getStringFlag(flags, 'column')
      const query = getStringFlag(flags, 'query')
      const tasks = await ctx.boardsService.listTasks({ boardIdOrName, columnIdOrTitle, query })
      if (json) {
        io.stdout(formatJson(tasks))
        return EXIT_CODES.OK
      }
      if (tasks.length === 0) {
        io.stdout('No tasks found.')
        return EXIT_CODES.OK
      }
      io.stdout(
        formatTable(
          ['ID', 'BOARD', 'COLUMN', 'PRIORITY', 'TITLE'],
          tasks.map((t) => [
            t.card.id,
            t.workspaceName,
            t.columnTitle,
            t.card.priority ?? 'low',
            t.card.text
          ])
        )
      )
      return EXIT_CODES.OK
    }

    case 'create': {
      const text = rest.join(' ').trim()
      if (!text) {
        throw new ValidationError(
          'Usage: writr tasks create <title> [--board <id>] [--column <col>] [--priority low|medium|high]'
        )
      }
      const boardIdOrName = getStringFlag(flags, 'board')
      const columnIdOrTitle = getStringFlag(flags, 'column')
      const description = getStringFlag(flags, 'description')
      const priority = getStringFlag(flags, 'priority') as KanbanCardPriority | undefined

      const created = await ctx.boardsService.createTask({
        text,
        boardIdOrName,
        columnIdOrTitle,
        description,
        priority
      })
      io.stdout(
        json
          ? formatJson(created)
          : `Created task "${created.card.text}" (${created.card.id}) in ${created.columnTitle}`
      )
      return EXIT_CODES.OK
    }

    case 'move': {
      const taskId = rest[0]
      const targetColumn = getStringFlag(flags, 'column')
      const posStr = getStringFlag(flags, 'position')
      if (!taskId || !targetColumn) {
        throw new ValidationError('Usage: writr tasks move <id> --column <col> [--position <n>]')
      }
      const position = posStr !== undefined ? Number.parseInt(posStr, 10) : undefined
      const moved = await ctx.boardsService.moveTask(taskId, targetColumn, position)
      io.stdout(
        json
          ? formatJson(moved)
          : `Moved task "${moved.card.text}" (${moved.card.id}) -> ${moved.columnTitle}`
      )
      return EXIT_CODES.OK
    }

    case 'update': {
      const taskId = rest[0]
      if (!taskId) {
        throw new ValidationError(
          'Usage: writr tasks update <id> [--title <t>] [--description <d>] [--priority <p>] [--complete|--incomplete]'
        )
      }
      const text = getStringFlag(flags, 'title')
      const description = getStringFlag(flags, 'description')
      const priority = getStringFlag(flags, 'priority') as KanbanCardPriority | undefined
      const complete = getBooleanFlag(flags, 'complete')
      const incomplete = getBooleanFlag(flags, 'incomplete')
      const completed = complete ? true : incomplete ? false : undefined

      const updated = await ctx.boardsService.updateTask(taskId, {
        text,
        description,
        priority,
        completed
      })
      io.stdout(json ? formatJson(updated) : `Updated task "${updated.card.text}" (${updated.card.id})`)
      return EXIT_CODES.OK
    }

    case 'delete':
    case 'rm': {
      const taskId = rest[0]
      if (!taskId) throw new ValidationError('Usage: writr tasks delete <id>')
      await ctx.boardsService.deleteTask(taskId)
      io.stdout(json ? formatJson({ deleted: true, id: taskId }) : `Deleted task ${taskId}`)
      return EXIT_CODES.OK
    }

    default:
      throw new ValidationError(
        `Unknown tasks subcommand "${action ?? ''}". Expected: list, create, move, update, delete`
      )
  }
}

async function handleWorkspaceCommand(
  ctx: WritrContext,
  action: string | undefined,
  rest: string[],
  json: boolean,
  io: OutputWriter
): Promise<number> {
  switch (action) {
    case 'list':
    case 'ls': {
      const list = await ctx.workspaceService.listWorkspaces()
      if (json) {
        io.stdout(formatJson(list))
        return EXIT_CODES.OK
      }
      io.stdout(
        formatTable(
          ['ACTIVE', 'NAME', 'PATH'],
          list.map((w) => [w.active ? '*' : '', w.name, w.path])
        )
      )
      return EXIT_CODES.OK
    }

    case 'current': {
      const current = ctx.workspaceService.getRootDir()
      io.stdout(json ? formatJson({ path: current }) : current)
      return EXIT_CODES.OK
    }

    case 'add': {
      const [name, dirPath] = rest
      if (!name || !dirPath) {
        throw new ValidationError('Usage: writr workspace add <name> <path>')
      }
      const added = await ctx.workspaceService.addWorkspace(name, dirPath)
      io.stdout(json ? formatJson(added) : `Added workspace "${added.name}" -> ${added.path}`)
      return EXIT_CODES.OK
    }

    case 'switch': {
      const target = rest.join(' ').trim()
      if (!target) throw new ValidationError('Usage: writr workspace switch <name|path|default>')
      const switched = await ctx.workspaceService.switchWorkspace(target)
      io.stdout(
        json
          ? formatJson(switched)
          : `Switched workspace to "${switched.name}" (${switched.path})`
      )
      return EXIT_CODES.OK
    }

    case 'remove':
    case 'rm': {
      const target = rest.join(' ').trim()
      if (!target) throw new ValidationError('Usage: writr workspace remove <name>')
      const removed = await ctx.workspaceService.removeWorkspace(target)
      if (!removed) throw new NotFoundError(`Workspace "${target}"`)
      io.stdout(json ? formatJson({ removed: true, target }) : `Removed workspace "${target}"`)
      return EXIT_CODES.OK
    }

    default:
      throw new ValidationError(
        `Unknown workspace subcommand "${action ?? ''}". Expected: list, current, add, switch, remove`
      )
  }
}
