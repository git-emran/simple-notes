import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { ConflictError, createWritrContext } from '@writr/core'
import { runCli, EXIT_CODES } from '../src/cli/commands.js'
import type { OutputWriter } from '../src/cli/formatters.js'

const makeTempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'writr-compat-test-'))

function silentIo(): OutputWriter {
  return {
    stdout: () => {},
    stderr: () => {},
    isTTY: false
  }
}

test('Cross-app compatibility: Desktop (core) <-> CLI <-> Desktop see identical notes, Kanban tasks, and conflict guards', async () => {
  const tmpRoot = await makeTempDir()
  const configDir = path.join(tmpRoot, 'config')
  const vaultDir = path.join(tmpRoot, 'shared-vault')

  const desktopCtx = await createWritrContext({
    configDir,
    defaultRootDir: vaultDir,
    enableWatcher: true
  })

  try {
    // 1. Electron desktop creates a note and sets status
    const note = await desktopCtx.notesService.createNote({
      name: 'CrossApp Sync',
      content: '# CrossApp Sync\nCreated from Electron.'
    })
    await desktopCtx.notesService.setNoteStatus(note.path, 'active')

    // 2. CLI reads the same note and edits its content
    const showBuf: string[] = []
    const showCode = await runCli(['notes', 'show', 'CrossApp Sync', '--json'], {
      configDir,
      defaultRootDir: vaultDir,
      io: {
        stdout: (t) => showBuf.push(t),
        stderr: () => {},
        isTTY: false
      }
    })
    assert.equal(showCode, EXIT_CODES.OK)
    const shown = JSON.parse(showBuf.join('\n')) as { content: string; status: string }
    assert.equal(shown.status, 'active')
    assert.match(shown.content, /Created from Electron/)

    const watcherPromise = new Promise<void>((resolve) => {
      const unsub = desktopCtx.bus.on('external:change', (ev) => {
        if (path.resolve(ev.path) === path.resolve(note.path)) {
          unsub()
          resolve()
        }
      })
      // Timeout guard in case CI FS delays inotify/FSEvents
      setTimeout(() => {
        unsub()
        resolve()
      }, 1500)
    })

    const editCode = await runCli(['notes', 'edit', 'CrossApp Sync'], {
      configDir,
      defaultRootDir: vaultDir,
      io: silentIo(),
      stdinText: '# CrossApp Sync\nEdited in CLI/TUI!\n'
    })
    assert.equal(editCode, EXIT_CODES.OK)
    await watcherPromise

    // 3. Desktop reads updated content cleanly & rejects stale optimistic save
    const refreshed = await desktopCtx.notesService.getNote(note.path)
    assert.match(refreshed.content, /Edited in CLI\/TUI!/)

    await assert.rejects(
      () =>
        desktopCtx.notesService.saveNote({
          path: note.path,
          content: 'Stale desktop overwrite',
          expectedMtimeMs: note.lastEditTime - 1000
        }),
      ConflictError
    )

    // 4. Desktop creates Kanban state, CLI creates + moves task, Desktop observes it
    await desktopCtx.boardsService.importLegacyState({
      activeWorkspaceId: 'ws-main',
      workspaces: [
        {
          id: 'ws-main',
          name: 'Main Board',
          columns: [
            { id: 'col-todo', title: 'To-do', cards: [] },
            { id: 'col-done', title: 'Done', cards: [] }
          ]
        }
      ]
    })

    const createTaskBuf: string[] = []
    const createTaskCode = await runCli(['tasks', 'create', 'Sync Kanban card', '--json'], {
      configDir,
      defaultRootDir: vaultDir,
      io: {
        stdout: (t) => createTaskBuf.push(t),
        stderr: () => {},
        isTTY: false
      }
    })
    assert.equal(createTaskCode, EXIT_CODES.OK)
    const createdCardId = (JSON.parse(createTaskBuf.join('\n')) as { card: { id: string } }).card.id

    const moveCode = await runCli(['tasks', 'move', createdCardId, '--column', 'done'], {
      configDir,
      defaultRootDir: vaultDir,
      io: silentIo()
    })
    assert.equal(moveCode, EXIT_CODES.OK)

    const desktopBoard = await desktopCtx.boardsService.getState()
    const doneCol = desktopBoard.workspaces[0].columns.find((c) => c.id === 'col-done')
    assert.ok(doneCol?.cards.some((c) => c.id === createdCardId && c.text === 'Sync Kanban card'))
  } finally {
    desktopCtx.close()
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})
