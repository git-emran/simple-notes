import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { ConflictError, createWritrContext, PathOutsideRootError } from '../src'

const makeTempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'writr-core-note-'))

test('NotesService enforces vault boundary, atomic saves, conflict detection, and metadata remapping', async () => {
  const tmpRoot = await makeTempDir()
  const vaultDir = path.join(tmpRoot, 'vault')
  const configDir = path.join(tmpRoot, 'config')

  const ctx = await createWritrContext({ configDir, defaultRootDir: vaultDir })
  try {
    // Reject path traversal
    await assert.rejects(
      () => ctx.notesService.saveNote({ path: path.join(tmpRoot, 'outside.md'), content: 'nope' }),
      PathOutsideRootError
    )

    // Create note & write content
    const created = await ctx.notesService.createNote({ name: 'Project Plan', content: '# Plan\n- [ ] Step 1\n' })
    assert.equal(created.title, 'Project Plan')
    assert.equal(created.todoTotal, 1)

    // Hidden directories (.writr, .git) and image/ are excluded from tree
    await fs.mkdir(path.join(vaultDir, '.writr'), { recursive: true })
    await fs.writeFile(path.join(vaultDir, '.writr', 'kanban.json'), '{}')
    await fs.mkdir(path.join(vaultDir, 'image'), { recursive: true })
    await fs.writeFile(path.join(vaultDir, 'image', 'pic.png'), 'png')

    const tree = await ctx.notesService.getFileTree()
    assert.equal(tree.length, 1)
    assert.equal(tree[0].name, 'Project Plan.md')

    // Optimistic conflict detection when file changes externally
    const saved1 = await ctx.notesService.saveNote({
      path: created.path,
      content: '# Plan\n- [x] Step 1\n',
      expectedMtimeMs: created.lastEditTime
    })

    await assert.rejects(
      () =>
        ctx.notesService.saveNote({
          path: created.path,
          content: '# Stale overwrite',
          expectedMtimeMs: created.lastEditTime - 5000
        }),
      ConflictError
    )

    // Metadata follows note on move/rename
    await ctx.notesService.setNoteStatus(created.path, 'active')
    await ctx.notesService.setNoteTag(created.path, 'roadmap')
    await ctx.notesService.toggleNotePin(created.path, true)

    const movedPath = path.join(vaultDir, 'Renamed Plan.md')
    const moved = await ctx.notesService.movePath(created.path, movedPath)
    assert.equal(moved, true)

    const metaAfterMove = await ctx.notesService.getMetadata()
    assert.equal(metaAfterMove.statuses['Renamed Plan.md'], 'active')
    assert.equal(metaAfterMove.tags['Renamed Plan.md'], 'roadmap')
    assert.deepEqual(metaAfterMove.pinned, ['Renamed Plan.md'])
    assert.ok(saved1.lastEditTime > 0)

    // Duplicate & Delete
    const dup = await ctx.notesService.duplicateNote(movedPath)
    assert.match(dup.title, /_copy$/)

    const deleted = await ctx.notesService.deletePath(movedPath, { permanent: true })
    assert.equal(deleted, true)
    const metaAfterDelete = await ctx.notesService.getMetadata()
    assert.equal(metaAfterDelete.statuses['Renamed Plan.md'], undefined)
    assert.deepEqual(metaAfterDelete.pinned, [])
  } finally {
    ctx.close()
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})
