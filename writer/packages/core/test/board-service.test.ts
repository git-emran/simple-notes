import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createWritrContext, ValidationError } from '../src'

const makeTempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'writr-core-board-'))

test('BoardsService manages boards, columns, tasks, moves, and legacy migration', async () => {
  const tmpRoot = await makeTempDir()
  const vaultDir = path.join(tmpRoot, 'vault')
  const configDir = path.join(tmpRoot, 'config')

  const ctx = await createWritrContext({ configDir, defaultRootDir: vaultDir })
  try {
    // Migrate legacy Electron localStorage board state
    const legacyResult = await ctx.boardsService.importLegacyState({
      activeWorkspaceId: 'ws-legacy',
      workspaces: [
        {
          id: 'ws-legacy',
          name: 'Engineering',
          columns: [
            { id: 'col-todo', title: 'To-do', cards: [{ id: 'c-1', text: 'Ship CLI' }] },
            { id: 'col-done', title: 'Done', cards: [] }
          ]
        }
      ]
    })
    assert.equal(legacyResult.migrated, true)

    // Second import should be no-op because .writr/kanban.json already exists
    const secondImport = await ctx.boardsService.importLegacyState({
      activeWorkspaceId: 'ws-other',
      workspaces: [{ id: 'ws-other', name: 'Overwrite', columns: [] }]
    })
    assert.equal(secondImport.migrated, false)

    // Create task by column name
    const created = await ctx.boardsService.createTask({
      text: 'Build TUI view',
      columnIdOrTitle: 'to-do',
      priority: 'high',
      description: 'Keyboard first'
    })
    assert.equal(created.columnId, 'col-todo')
    assert.equal(created.card.priority, 'high')

    // Move task to Done by column title
    const moved = await ctx.boardsService.moveTask(created.card.id, 'done')
    assert.equal(moved.columnId, 'col-done')

    // Update task
    const updated = await ctx.boardsService.updateTask(created.card.id, {
      text: 'Build TUI v2',
      completed: true
    })
    assert.equal(updated.card.text, 'Build TUI v2')
    assert.equal(updated.card.completed, true)

    // Guard deleting last remaining board
    await assert.rejects(() => ctx.boardsService.deleteBoard('Engineering'), ValidationError)

    // Create & switch board
    const secondBoard = await ctx.boardsService.createBoard('Personal')
    assert.equal(secondBoard.name, 'Personal')
    const listed = await ctx.boardsService.listBoards()
    assert.equal(listed.activeWorkspaceId, secondBoard.id)
    assert.equal(listed.workspaces.length, 2)

    await ctx.boardsService.deleteTask(created.card.id)
    const remaining = await ctx.boardsService.listTasks({ boardIdOrName: 'Engineering' })
    assert.equal(remaining.length, 1)
  } finally {
    ctx.close()
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})

test('BoardsService/NotesService never lose concurrent updates from two independent contexts', async () => {
  const { createWritrContext } = await import('../src/index')
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'writr-concurrency-'))
  const vault = path.join(tmp, 'vault')
  try {
    // Two contexts == two apps (e.g. desktop + CLI) sharing one vault, sharing nothing in memory.
    const a = await createWritrContext({ configDir: path.join(tmp, 'cfgA'), defaultRootDir: vault })
    const b = await createWritrContext({ configDir: path.join(tmp, 'cfgB'), defaultRootDir: vault })
    const note = await a.notesService.createNote({ name: 'N', content: 'x' })

    const jobs: Promise<unknown>[] = []
    for (let i = 0; i < 12; i++) {
      jobs.push(a.boardsService.createTask({ text: `a-${i}` }))
      jobs.push(b.boardsService.createTask({ text: `b-${i}` }))
    }
    jobs.push(a.notesService.setNoteTag(note.path, 'tag-a'))
    jobs.push(b.notesService.setNoteStatus(note.path, 'active'))
    jobs.push(b.notesService.toggleNotePin(note.path, true))
    await Promise.all(jobs)

    const tasks = await a.boardsService.listTasks()
    assert.equal(tasks.length, 24, 'every concurrently created task must survive')
    const meta = await b.notesService.getMetadata()
    assert.equal(Object.values(meta.tags)[0], 'tag-a')
    assert.equal(Object.values(meta.statuses)[0], 'active')
    assert.equal(meta.pinned.length, 1)
    a.close()
    b.close()
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
})
