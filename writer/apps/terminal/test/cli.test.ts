import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { CLI_VERSION, EXIT_CODES, runCli } from '../src/cli/commands.js'
import type { OutputWriter } from '../src/cli/formatters.js'

const makeTempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'writr-cli-test-'))

function createBufferedIo(isTTY = false): {
  io: OutputWriter
  stdout: () => string
  stderr: () => string
} {
  const out: string[] = []
  const err: string[] = []
  return {
    io: {
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
      isTTY
    },
    stdout: () => out.join('\n'),
    stderr: () => err.join('\n')
  }
}

test('CLI supports notes, boards, tasks, workspaces, search, JSON output, and predictable exit codes', async () => {
  const tmpRoot = await makeTempDir()
  const configDir = path.join(tmpRoot, 'config')
  const defaultRoot = path.join(tmpRoot, 'vault-default')
  const secondVault = path.join(tmpRoot, 'vault-work')

  try {
    // --version
    {
      const buf = createBufferedIo()
      const code = await runCli(['--version', '--json'], { io: buf.io, configDir, defaultRootDir: defaultRoot })
      assert.equal(code, EXIT_CODES.OK)
      assert.deepEqual(JSON.parse(buf.stdout()), { version: CLI_VERSION })
    }

    // Create note
    {
      const buf = createBufferedIo()
      const code = await runCli(
        ['notes', 'create', 'Project Ideas', '--content', '# Project Ideas\nUse TypeScript cleanly.'],
        { io: buf.io, configDir, defaultRootDir: defaultRoot }
      )
      assert.equal(code, EXIT_CODES.OK)
      assert.match(buf.stdout(), /Created Project Ideas\.md/)
    }

    // List notes --json
    {
      const buf = createBufferedIo()
      const code = await runCli(['notes', 'list', '--json'], {
        io: buf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(code, EXIT_CODES.OK)
      const list = JSON.parse(buf.stdout()) as Array<{ title: string }>
      assert.equal(list.length, 1)
      assert.equal(list[0].title, 'Project Ideas')
    }

    // Edit via stdinText + status + tag
    {
      const buf = createBufferedIo()
      const editCode = await runCli(['notes', 'edit', 'Project Ideas', '--json'], {
        io: buf.io,
        configDir,
        defaultRootDir: defaultRoot,
        stdinText: '# Project Ideas\nUpdated with stdin content and typescript search hit.\n'
      })
      assert.equal(editCode, EXIT_CODES.OK)

      const statusBuf = createBufferedIo()
      const statusCode = await runCli(['notes', 'status', 'Project Ideas', 'active', '--json'], {
        io: statusBuf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(statusCode, EXIT_CODES.OK)
      assert.equal(JSON.parse(statusBuf.stdout()).status, 'active')
    }

    // Search notes
    {
      const buf = createBufferedIo()
      const code = await runCli(['notes', 'search', 'typescript', '--json'], {
        io: buf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(code, EXIT_CODES.OK)
      const results = JSON.parse(buf.stdout()) as Array<{ title: string }>
      assert.equal(results.length, 1)
      assert.equal(results[0].title, 'Project Ideas')
    }

    // Boards & Tasks
    let createdBoardId = ''
    {
      const buf = createBufferedIo()
      const code = await runCli(['boards', 'create', 'Development', '--json'], {
        io: buf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(code, EXIT_CODES.OK)
      createdBoardId = (JSON.parse(buf.stdout()) as { id: string }).id
    }

    let createdTaskId = ''
    {
      const buf = createBufferedIo()
      const code = await runCli(
        ['tasks', 'create', 'Implement authentication', '--board', createdBoardId, '--priority', 'high', '--json'],
        { io: buf.io, configDir, defaultRootDir: defaultRoot }
      )
      assert.equal(code, EXIT_CODES.OK)
      createdTaskId = (JSON.parse(buf.stdout()) as { card: { id: string } }).card.id
    }

    {
      const buf = createBufferedIo()
      const code = await runCli(['tasks', 'move', createdTaskId, '--column', 'done', '--json'], {
        io: buf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(code, EXIT_CODES.OK)
      assert.equal((JSON.parse(buf.stdout()) as { columnId: string }).columnId, 'col-done')
    }

    // Workspaces
    {
      const addBuf = createBufferedIo()
      const addCode = await runCli(['workspace', 'add', 'work', secondVault, '--json'], {
        io: addBuf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(addCode, EXIT_CODES.OK)

      const swBuf = createBufferedIo()
      const swCode = await runCli(['workspace', 'switch', 'work', '--json'], {
        io: swBuf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(swCode, EXIT_CODES.OK)
      assert.equal(JSON.parse(swBuf.stdout()).path, path.resolve(secondVault))

      const curBuf = createBufferedIo()
      await runCli(['workspace', 'current'], {
        io: curBuf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(curBuf.stdout().trim(), path.resolve(secondVault))
    }

    // Error exit codes
    {
      const missingBuf = createBufferedIo()
      const missingCode = await runCli(['notes', 'show', 'DoesNotExist', '--json'], {
        io: missingBuf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(missingCode, EXIT_CODES.NOT_FOUND)

      const badPathBuf = createBufferedIo()
      const badPathCode = await runCli(['notes', 'create', '../escape', '--vault', defaultRoot], {
        io: badPathBuf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(badPathCode, EXIT_CODES.FORBIDDEN_PATH)

      const badCmdBuf = createBufferedIo()
      const badCmdCode = await runCli(['unknowncmd'], {
        io: badCmdBuf.io,
        configDir,
        defaultRootDir: defaultRoot
      })
      assert.equal(badCmdCode, EXIT_CODES.USAGE_OR_VALIDATION)
    }
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})
