import fs from 'node:fs/promises'
import path from 'node:path'
import type { Command } from '@commander-js/extra-typings'
import {
  ensurePathWithinRoot,
  flattenFileNodes,
  getTitleFromFileName,
  NotFoundError,
  ValidationError,
  type FileNode,
  type NoteStatus,
  type WritrContext
} from '@writr/core'
import { runExternalEditorOnFile } from '../../tui/editor.js'
import { readConfig } from '../config-store.js'
import { emit, withContext, type CliEnv } from '../context.js'
import { formatJson, formatTable, formatTimestamp } from '../formatters.js'
import { confirmAction } from '../prompt.js'
import { resolveBodyInput } from '../stdin.js'

const joinArgs = (parts: string[] | undefined): string => (parts ?? []).join(' ').trim()
const toSlash = (value: string): string => value.replace(/\\/g, '/')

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

function renderTree(nodes: FileNode[], prefix = ''): string[] {
  return nodes.flatMap((node, i) => {
    const last = i === nodes.length - 1
    const line = `${prefix}${last ? '`-- ' : '|-- '}${node.name}${node.children ? '/' : ''}`
    return [line, ...renderTree(node.children ?? [], `${prefix}${last ? '    ' : '|   '}`)]
  })
}

export function registerNotes(program: Command, env: CliEnv): void {
  const { io, runtime } = env
  const notes = program.command('notes').alias('note').description('Manage Markdown notes in the active vault')

  notes
    .command('list')
    .alias('ls')
    .description('List notes in the active workspace')
    .action(async (_o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const rootDir = ctx.notesService.getRootDir()
        const [tree, meta] = await Promise.all([ctx.notesService.getFileTree(), ctx.notesService.getMetadata()])
        const items = flattenFileNodes(tree).map((file) => {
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
        if (g.json) return io.stdout(formatJson(items))
        if (items.length === 0) return io.stdout(`No notes found in ${rootDir}`)
        io.stdout(
          formatTable(
            ['NOTE', 'STATUS', 'TAG', 'UPDATED'],
            items.map((i) => [i.relativePath, i.status ?? '-', i.tag ?? '-', formatTimestamp(i.lastEditTime ?? undefined)])
          )
        )
      })
    )

  notes
    .command('tree')
    .description('Show the vault as a folder tree')
    .action(async (_o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const tree = await ctx.notesService.getFileTree()
        if (g.json) return io.stdout(formatJson(tree))
        io.stdout([ctx.notesService.getRootDir(), ...renderTree(tree)].join('\n'))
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
        emit(env, g, created, `Created ${created.relativePath} (${created.path})`)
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
        const head = [
          `# ${doc.relativePath}`,
          payload.status ? `status=${payload.status}` : null,
          payload.tag ? `tag=${payload.tag}` : null
        ]
          .filter(Boolean)
          .join('  ')
        io.stdout(`${head}\n${'-'.repeat(40)}\n${doc.content}`)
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
          return emit(env, g, { path: saved.path, lastEditTime: saved.lastEditTime, updated: true }, `Updated ${doc.relativePath}`)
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
          res.unchanged ? `No changes made to ${doc.relativePath}` : `Saved ${doc.relativePath}`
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
        emit(env, g, { path: saved.path, lastEditTime: saved.lastEditTime, appended: true }, `Appended to ${doc.relativePath}`)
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
          permanent ? `Deleted ${name}` : `Deleted ${name} (moved to .writr/trash)`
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
        emit(env, g, { moved: true, from, to, path: dest }, `Moved ${from} -> ${to}`)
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
        emit(env, g, doc, `Created ${doc.relativePath} (${doc.path})`)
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
        emit(env, g, { created: true, path: abs }, `Created folder ${toSlash(path.relative(root, abs))}`)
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
          emit(env, g, { path: doc.relativePath, pinned: isPinned }, `${isPinned ? 'Pinned' : 'Unpinned'} ${doc.relativePath}`)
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
        emit(env, g, { path: created, relativePath: rel }, `Created ${rel} (${created})`)
      })
    )

  notes
    .command('search')
    .description('Full-text and metadata search')
    .argument('[query...]')
    .option('--status <status>', 'filter by status')
    .option('--tag <tag>', 'filter by tag')
    .action(async (queryParts, opts, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const query = joinArgs(queryParts)
        if (!query && !opts.status && !opts.tag) {
          throw new ValidationError('Usage: writr notes search <query> [--status ...] [--tag ...]')
        }
        const matches = await ctx.searchService.searchNotes({ query, status: opts.status, tag: opts.tag })
        if (g.json) return io.stdout(formatJson(matches))
        if (matches.length === 0) return io.stdout('No matching notes.')
        io.stdout(
          formatTable(
            ['NOTE', 'LINE', 'MATCH'],
            matches.map((m) => [m.relativePath, m.lineNumber ? String(m.lineNumber) : '-', m.snippet ?? m.firstLine ?? '-'])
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
        emit(env, g, doc, `${doc.relativePath} (${doc.path})`)
      })
    )

  notes
    .command('status')
    .description('Get or set a note status (active, "on hold", completed, dropped, clear)')
    .argument('<note>')
    .argument('[status]')
    .action(async (target, value, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const doc = await ctx.notesService.getNote(target)
        if (!value) {
          const meta = await ctx.notesService.getMetadata()
          const current = meta.statuses[doc.relativePath] ?? null
          return emit(env, g, { path: doc.relativePath, status: current }, current ?? 'none')
        }
        const meta = await ctx.notesService.setNoteStatus(doc.path, value === 'clear' ? '' : (value as NoteStatus))
        const updated = meta.statuses[doc.relativePath] ?? null
        emit(env, g, { path: doc.relativePath, status: updated }, `Status for ${doc.relativePath}: ${updated ?? 'cleared'}`)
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
          return emit(env, g, { path: doc.relativePath, tag: current }, current ?? 'none')
        }
        const meta = await ctx.notesService.setNoteTag(doc.path, value === 'clear' ? null : value)
        const updated = meta.tags[doc.relativePath] ?? null
        emit(env, g, { path: doc.relativePath, tag: updated }, `Tag for ${doc.relativePath}: ${updated ?? 'cleared'}`)
      })
    )
}
