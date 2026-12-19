import fs from 'node:fs/promises'
import path from 'node:path'
import { Argument, type Command } from '@commander-js/extra-typings'
import {
  ensurePathWithinRoot,
  flattenFileNodes,
  getTitleFromFileName,
  NOTE_STATUS_VALUES,
  NotFoundError,
  ValidationError,
  type FileNode,
  type NoteStatus,
  type VaultMetadataState,
  type WritrContext
} from '@writr/core'
import { runExternalEditorOnFile } from '../../tui/editor.js'
import { readConfig } from '../config-store.js'
import { emit, withContext, type CliEnv } from '../context.js'
import { formatJson, formatTable, formatTimestamp } from '../formatters.js'
import { confirmAction } from '../prompt.js'
import { resolveBodyInput } from '../stdin.js'
import type { Theme } from '../theme.js'

const joinArgs = (parts: string[] | undefined): string => (parts ?? []).join(' ').trim()
const toSlash = (value: string): string => value.replace(/\\/g, '/')
const VALID_STATUS_CHOICES = [...NOTE_STATUS_VALUES, 'clear'] as const

/** Resolves a note (title / relative path / absolute path) or an existing folder inside the vault. */
async function resolveTarget(
  ctx: WritrContext,
  input: string
): Promise<{ abs: string; isDir: boolean }> {
  const root = ctx.notesService.getRootDir()
  const candidate = path.isAbsolute(input) ? path.resolve(input) : path.resolve(root, input)
  const stat = await fs.stat(candidate).catch(() => null)
  if (stat?.isDirectory()) {
    ensurePathWithinRoot(root, candidate, { allowRoot: false })
    return { abs: candidate, isDir: true }
  }
  return { abs: await ctx.notesService.resolveNotePath(input), isDir: false }
}

function renderTree(
  nodes: FileNode[],
  rootDir: string,
  meta: VaultMetadataState,
  theme: Theme,
  prefix = ''
): string[] {
  const styled = theme.enabled
  return nodes.flatMap((node, i) => {
    const last = i === nodes.length - 1
    const branch = styled ? theme.dim(last ? '└── ' : '├── ') : last ? '`-- ' : '|-- '
    const nextPrefix = prefix + (styled ? theme.dim(last ? '    ' : '│   ') : last ? '    ' : '|   ')

    if (node.children) {
      const label = styled ? theme.bold(theme.blue(`${node.name}/`)) : `${node.name}/`
      return [`${prefix}${branch}${label}`, ...renderTree(node.children, rootDir, meta, theme, nextPrefix)]
    }

    const rel = toSlash(path.relative(rootDir, node.path))
    const badges: string[] = []
    if (styled) {
      if (meta.pinned.includes(rel)) badges.push(theme.yellow('★'))
      if (meta.statuses[rel]) badges.push(theme.status(meta.statuses[rel]))
      if (meta.tags[rel]) badges.push(theme.tag(meta.tags[rel]))
    }
    const suffix = badges.length > 0 ? `  ${badges.join(' ')}` : ''
    return [`${prefix}${branch}${node.name}${suffix}`]
  })
}

export function registerNotes(program: Command, env: CliEnv): void {
  const { io, runtime, theme } = env
  const notes = program.command('notes').alias('note').description('Manage Markdown notes in the active vault')

  notes
    .command('list')
    .alias('ls')
    .description('List notes in the active workspace')
    .option('--status <status>', `filter by status (${NOTE_STATUS_VALUES.join(', ')})`)
    .option('--tag <tag>', 'filter by tag')
    .option('--pinned', 'show only pinned notes')
    .action(async (opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const rootDir = ctx.notesService.getRootDir()
        const [tree, meta] = await Promise.all([ctx.notesService.getFileTree(), ctx.notesService.getMetadata()])
        let items = flattenFileNodes(tree).map((file) => {
          const rel = toSlash(path.relative(rootDir, file.path))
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
        if (opts.status) {
          const needle = opts.status.toLowerCase()
          items = items.filter((i) => i.status?.toLowerCase() === needle)
        }
        if (opts.tag) {
          const needle = opts.tag.toLowerCase()
          items = items.filter((i) => i.tag?.toLowerCase() === needle)
        }
        if (opts.pinned) {
          items = items.filter((i) => i.pinned)
        }
        if (g.json) return io.stdout(formatJson(items))
        if (items.length === 0) return io.stdout(theme.dim(`No notes found in ${rootDir}`))
        io.stdout(
          formatTable(
            ['NOTE', 'STATUS', 'TAG', 'UPDATED'],
            items.map((i) => {
              const pin = i.pinned && theme.enabled ? `${theme.yellow('★')} ` : ''
              const noteCell = theme.enabled ? `${pin}${theme.path(i.relativePath)}` : i.relativePath
              const updated = formatTimestamp(i.lastEditTime ?? undefined, { relative: theme.enabled })
              return [
                noteCell,
                theme.status(i.status),
                theme.tag(i.tag ?? ''),
                theme.dim(updated)
              ]
            }),
            { theme }
          )
        )
      })
    )

  notes
    .command('tree')
    .description('Show the vault as a folder tree')
    .action(async (_o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const rootDir = ctx.notesService.getRootDir()
        const [tree, meta] = await Promise.all([ctx.notesService.getFileTree(), ctx.notesService.getMetadata()])
        if (g.json) return io.stdout(formatJson(tree))
        const header = theme.enabled ? theme.heading(rootDir) : rootDir
        io.stdout([header, ...renderTree(tree, rootDir, meta, theme)].join('\n'))
      })
    )

  notes
    .command('create')
    .alias('new')
    .description('Create a note (body from --content, --stdin or a pipe)')
    .argument('[title...]', 'note title')
    .option('--dir <dir>', 'parent directory inside the vault')
    .option('--content <text>', 'note body ("-" reads stdin)')
    .option('--stdin', 'read the note body from stdin')
    .action(async (title, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const name = joinArgs(title) || undefined
        const body = await resolveBodyInput(runtime, opts)
        const content = body ?? (name ? `# ${name}\n\n` : '')
        const created = await ctx.notesService.createNote({ parentDir: opts.dir, name, content })
        emit(
          env,
          g,
          created,
          theme.ok(`Created ${theme.path(created.relativePath)} ${theme.dim(`(${created.path})`)}`)
        )
      })
    )

  notes
    .command('show')
    .alias('read')
    .description('Print a note and its metadata')
    .argument('<note...>', 'note title, relative path or absolute path')
    .action(async (target, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const doc = await ctx.notesService.getNote(joinArgs(target))
        const meta = await ctx.notesService.getMetadata()
        const payload = {
          ...doc,
          status: meta.statuses[doc.relativePath] ?? null,
          tag: meta.tags[doc.relativePath] ?? null,
          pinned: meta.pinned.includes(doc.relativePath)
        }
        if (g.json) return io.stdout(formatJson(payload))
        if (!io.isTTY) return io.stdout(doc.content)
        const badges = [
          payload.pinned ? theme.yellow('★ pinned') : null,
          payload.status ? theme.status(payload.status) : null,
          payload.tag ? theme.tag(payload.tag) : null
        ].filter(Boolean)
        const head = [theme.heading(doc.relativePath), ...badges].join('  ')
        const width = Math.max(40, Math.min(72, (process.stdout.columns ?? 60) - 2))
        io.stdout(`${head}\n${theme.rule(width)}\n${theme.renderMarkdown(doc.content)}`)
      })
    )

  notes
    .command('path')
    .description('Print the absolute path of a note (handy for scripts and editors)')
    .argument('<note...>')
    .action(async (target, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const abs = await ctx.notesService.resolveNotePath(joinArgs(target))
        emit(env, g, { path: abs }, abs)
      })
    )

  notes
    .command('edit')
    .description('Replace a note body (--content, --stdin, pipe) or open an external editor')
    .argument('<note...>')
    .option('--content <text>', 'new body ("-" reads stdin)')
    .option('--stdin', 'read the new body from stdin')
    .option('--editor <command>', 'external editor command (overrides config and $VISUAL/$EDITOR)')
    .action(async (target, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const doc = await ctx.notesService.getNote(joinArgs(target))
        const next = await resolveBodyInput(runtime, opts)
        if (next !== undefined) {
          const saved = await ctx.notesService.saveNote({
            path: doc.path,
            content: next,
            expectedMtimeMs: doc.lastEditTime
          })
          return emit(
            env,
            g,
            { path: saved.path, lastEditTime: saved.lastEditTime, updated: true },
            theme.ok(`Updated ${theme.path(doc.relativePath)}`)
          )
        }

        if (!(runtime.isStdinTTY ?? Boolean(process.stdin.isTTY))) {
          throw new ValidationError('Non-interactive mode requires --content <text> or piped stdin for `writr notes edit`.')
        }
        const cfg = await readConfig(runtime)
        const res = await runExternalEditorOnFile(doc.path, {
          editorCmd: opts.editor,
          configEditor: cfg.editor
        })
        if (res.error) throw new Error(res.error)
        emit(
          env,
          g,
          { path: doc.path, saved: res.saved, unchanged: res.unchanged },
          res.unchanged
            ? theme.dim(`No changes made to ${doc.relativePath}`)
            : theme.ok(`Saved ${theme.path(doc.relativePath)}`)
        )
      })
    )

  notes
    .command('append')
    .description('Append text to a note (--content, --stdin, or a pipe)')
    .argument('<note...>')
    .option('--content <text>', 'text to append ("-" reads stdin)')
    .option('--stdin', 'read the text from stdin')
    .action(async (target, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const doc = await ctx.notesService.getNote(joinArgs(target))
        const addition = await resolveBodyInput(runtime, opts)
        if (addition === undefined || addition === '') {
          throw new ValidationError('Nothing to append: pass --content <text>, --stdin or pipe text in.')
        }
        const separator = doc.content === '' || doc.content.endsWith('\n') ? '' : '\n'
        const saved = await ctx.notesService.saveNote({
          path: doc.path,
          content: `${doc.content}${separator}${addition}`,
          expectedMtimeMs: doc.lastEditTime
        })
        emit(
          env,
          g,
          { path: saved.path, lastEditTime: saved.lastEditTime, appended: true },
          theme.ok(`Appended to ${theme.path(doc.relativePath)}`)
        )
      })
    )

  notes
    .command('delete')
    .alias('rm')
    .description('Delete a note or folder (moved to <vault>/.writr/trash unless --permanent)')
    .argument('<note...>')
    .option('--permanent', 'delete for good instead of moving to the vault trash')
    .action(async (target, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const name = joinArgs(target)
        const resolved = await resolveTarget(ctx, name)
        const rel = toSlash(path.relative(ctx.notesService.getRootDir(), resolved.abs))
        const permanent = opts.permanent === true
        await confirmAction(env, g, `${permanent ? 'Permanently delete' : 'Delete'} ${rel}?`)
        const deleted = await ctx.notesService.deletePath(resolved.abs, { permanent })
        if (!deleted) throw new NotFoundError(`Note "${name}"`)
        emit(
          env,
          g,
          { deleted: true, target: name, path: resolved.abs, permanent },
          permanent
            ? theme.ok(`Deleted ${name}`)
            : theme.ok(`Deleted ${name} ${theme.dim('(moved to .writr/trash)')}`)
        )
      })
    )

  notes
    .command('mv')
    .alias('rename')
    .description('Move or rename a note or folder (destination is relative to the vault)')
    .argument('<source>')
    .argument('<destination>')
    .action(async (source, destination, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const root = ctx.notesService.getRootDir()
        const src = await resolveTarget(ctx, source)
        let dest = path.isAbsolute(destination) ? path.resolve(destination) : path.resolve(root, destination)
        const destStat = await fs.stat(dest).catch(() => null)
        if (destStat?.isDirectory()) dest = path.join(dest, path.basename(src.abs))
        else if (!src.isDir && !path.extname(dest)) dest += path.extname(src.abs) || '.md'
        ensurePathWithinRoot(root, dest, { allowRoot: false })
        if (await fs.stat(dest).then(() => true, () => false)) {
          throw new ValidationError(`Destination already exists: ${toSlash(path.relative(root, dest))}`)
        }
        const moved = await ctx.notesService.movePath(src.abs, dest)
        if (!moved) throw new NotFoundError(`Note "${source}"`)
        const from = toSlash(path.relative(root, src.abs))
        const to = toSlash(path.relative(root, dest))
        emit(
          env,
          g,
          { moved: true, from, to, path: dest },
          theme.ok(`Moved ${from} ${theme.dim('->')} ${theme.path(to)}`)
        )
      })
    )

  notes
    .command('cp')
    .alias('duplicate')
    .description('Duplicate a note (creates <name>_copy.md next to it)')
    .argument('<note...>')
    .action(async (target, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const doc = await ctx.notesService.duplicateNote(joinArgs(target))
        emit(
          env,
          g,
          doc,
          theme.ok(`Created ${theme.path(doc.relativePath)} ${theme.dim(`(${doc.path})`)}`)
        )
      })
    )

  notes
    .command('mkdir')
    .description('Create a folder (and parents) inside the vault')
    .argument('<folder...>')
    .action(async (folder, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const root = ctx.notesService.getRootDir()
        const abs = ensurePathWithinRoot(root, joinArgs(folder), { allowRoot: false })
        if (!(await ctx.notesService.ensureDirectory(abs))) throw new Error(`Could not create folder ${abs}`)
        const rel = toSlash(path.relative(root, abs))
        emit(env, g, { created: true, path: abs }, theme.ok(`Created folder ${theme.blue(rel)}`))
      })
    )

  for (const [name, pinned] of [
    ['pin', true],
    ['unpin', false]
  ] as const) {
    notes
      .command(name)
      .description(pinned ? 'Pin a note' : 'Unpin a note')
      .argument('<note...>')
      .action(async (target, _o, cmd) =>
        withContext(cmd, env, async (ctx, g) => {
          const doc = await ctx.notesService.getNote(joinArgs(target))
          const meta = await ctx.notesService.toggleNotePin(doc.path, pinned)
          const isPinned = meta.pinned.includes(doc.relativePath)
          emit(
            env,
            g,
            { path: doc.relativePath, pinned: isPinned },
            theme.ok(`${isPinned ? 'Pinned' : 'Unpinned'} ${theme.path(doc.relativePath)}`)
          )
        })
      )
  }

  notes
    .command('canvas')
    .description('Create a new canvas file (.canvas)')
    .argument('[name...]', 'canvas name')
    .option('--dir <dir>', 'parent directory inside the vault')
    .action(async (name, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const root = ctx.notesService.getRootDir()
        const parent = opts.dir ? ensurePathWithinRoot(root, opts.dir) : undefined
        const created = await ctx.notesService.createCanvas(parent, joinArgs(name) || undefined)
        const rel = toSlash(path.relative(root, created))
        emit(
          env,
          g,
          { path: created, relativePath: rel },
          theme.ok(`Created ${theme.path(rel)} ${theme.dim(`(${created})`)}`)
        )
      })
    )

  notes
    .command('search')
    .description('Full-text and metadata search')
    .argument('[query...]')
    .option('--status <status>', 'filter by status')
    .option('--tag <tag>', 'filter by tag')
    .option('-n, --limit <n>', 'maximum number of results')
    .action(async (queryParts, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const query = joinArgs(queryParts)
        if (!query && !opts.status && !opts.tag) {
          throw new ValidationError('Usage: writr notes search <query> [--status ...] [--tag ...] [--limit <n>]')
        }
        let limit: number | undefined
        if (opts.limit !== undefined) {
          const parsed = Number.parseInt(opts.limit, 10)
          if (!Number.isFinite(parsed) || parsed <= 0 || String(parsed) !== opts.limit.trim()) {
            throw new ValidationError(`Invalid --limit value "${opts.limit}". Expected a positive integer.`)
          }
          limit = parsed
        }
        const matches = await ctx.searchService.searchNotes({ query, status: opts.status, tag: opts.tag, limit })
        if (g.json) return io.stdout(formatJson(matches))
        if (matches.length === 0) return io.stdout(theme.dim('No matching notes.'))
        io.stdout(
          formatTable(
            ['NOTE', 'LINE', 'MATCH'],
            matches.map((m) => [
              theme.path(m.relativePath),
              theme.dim(m.lineNumber ? String(m.lineNumber) : '-'),
              theme.highlightMatch(m.snippet ?? m.firstLine ?? '-', query)
            ]),
            { theme, align: ['left', 'right', 'left'] }
          )
        )
      })
    )

  notes
    .command('daily')
    .description("Open or create today's daily note")
    .action(async (_o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const doc = await ctx.notesService.createDailyNote()
        emit(
          env,
          g,
          doc,
          theme.ok(`${theme.path(doc.relativePath)} ${theme.dim(`(${doc.path})`)}`)
        )
      })
    )

  notes
    .command('status')
    .description('Get or set a note status (active, "on hold", completed, dropped, clear)')
    .argument('<note>')
    .addArgument(new Argument('[status]', 'new status').choices([...VALID_STATUS_CHOICES]))
    .action(async (target, value, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const doc = await ctx.notesService.getNote(target)
        if (!value) {
          const meta = await ctx.notesService.getMetadata()
          const current = meta.statuses[doc.relativePath] ?? null
          return emit(env, g, { path: doc.relativePath, status: current }, current ? theme.status(current) : 'none')
        }
        const meta = await ctx.notesService.setNoteStatus(doc.path, value === 'clear' ? '' : (value as NoteStatus))
        const updated = meta.statuses[doc.relativePath] ?? null
        emit(
          env,
          g,
          { path: doc.relativePath, status: updated },
          theme.ok(`Status for ${theme.path(doc.relativePath)}: ${updated ? theme.status(updated) : theme.dim('cleared')}`)
        )
      })
    )

  notes
    .command('tag')
    .description('Get or set a note tag ("clear" removes it)')
    .argument('<note>')
    .argument('[tag...]')
    .action(async (target, tagParts, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const doc = await ctx.notesService.getNote(target)
        const value = joinArgs(tagParts)
        if (!value) {
          const meta = await ctx.notesService.getMetadata()
          const current = meta.tags[doc.relativePath] ?? null
          return emit(env, g, { path: doc.relativePath, tag: current }, current ? theme.tag(current) : 'none')
        }
        const meta = await ctx.notesService.setNoteTag(doc.path, value === 'clear' ? null : value)
        const updated = meta.tags[doc.relativePath] ?? null
        emit(
          env,
          g,
          { path: doc.relativePath, tag: updated },
          theme.ok(`Tag for ${theme.path(doc.relativePath)}: ${updated ? theme.tag(updated) : theme.dim('cleared')}`)
        )
      })
    )
}
