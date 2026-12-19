import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { EXIT_CODES, runCli } from '../src/cli/commands.js'

interface Sandbox {
  root: string
  configDir: string
  vault: string
  run: (args: string[], extra?: { stdinText?: string; isStdinTTY?: boolean }) => Promise<{ code: number; out: string; err: string }>
  json: <T = unknown>(args: string[]) => Promise<T>
  cleanup: () => Promise<void>
}

async function sandbox(): Promise<Sandbox> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'writr-cli-cmd-'))
  const configDir = path.join(root, 'config')
  const vault = path.join(root, 'vault')
  const run: Sandbox['run'] = async (args, extra = {}) => {
    const out: string[] = []
    const err: string[] = []
    const code = await runCli(args, {
      configDir,
      defaultRootDir: vault,
      io: { stdout: (t) => out.push(t), stderr: (t) => err.push(t), isTTY: false, write: (t) => out.push(t) },
      ...extra
    })
    return { code, out: out.join('\n'), err: err.join('\n') }
  }
  return {
    root,
    configDir,
    vault,
    run,
    json: async (args) => {
      const r = await run([...args, '--json'])
      assert.equal(r.code, EXIT_CODES.OK, `${args.join(' ')} failed: ${r.err}`)
      return JSON.parse(r.out)
    },
    cleanup: () => fs.rm(root, { recursive: true, force: true })
  }
}

const exists = (p: string) => fs.stat(p).then(() => true, () => false)

test('notes: tree, mkdir, mv, cp, append, pin/unpin, path, canvas', async () => {
  const sb = await sandbox()
  try {
    await sb.json(['notes', 'create', 'Alpha', '--content', '# Alpha'])
    assert.equal((await sb.json<{ created: boolean }>(['notes', 'mkdir', 'Projects/2026'])).created, true)

    const moved = await sb.json<{ from: string; to: string }>(['notes', 'mv', 'Alpha', 'Projects/2026'])
    assert.deepEqual([moved.from, moved.to], ['Alpha.md', 'Projects/2026/Alpha.md'])

    // rename within the same folder keeps the extension
    const renamed = await sb.json<{ to: string }>(['notes', 'mv', 'Projects/2026/Alpha.md', 'Projects/2026/Beta'])
    assert.equal(renamed.to, 'Projects/2026/Beta.md')

    await sb.json(['notes', 'append', 'Beta', '--content', 'second line'])
    const shown = await sb.run(['notes', 'show', 'Beta'])
    assert.equal(shown.out, '# Alpha\nsecond line')

    const copy = await sb.json<{ relativePath: string }>(['notes', 'cp', 'Beta'])
    assert.equal(copy.relativePath, 'Projects/2026/Beta_copy.md')

    assert.equal((await sb.json<{ pinned: boolean }>(['notes', 'pin', 'Beta'])).pinned, true)
    const listed = await sb.json<Array<{ relativePath: string; pinned: boolean }>>(['notes', 'list'])
    assert.equal(listed.find((n) => n.relativePath === 'Projects/2026/Beta.md')?.pinned, true)
    assert.equal((await sb.json<{ pinned: boolean }>(['notes', 'unpin', 'Beta'])).pinned, false)

    const abs = (await sb.json<{ path: string }>(['notes', 'path', 'Beta'])).path
    assert.equal(abs, path.join(sb.vault, 'Projects', '2026', 'Beta.md'))

    const canvas = await sb.json<{ relativePath: string }>(['notes', 'canvas', 'Sketch'])
    assert.equal(canvas.relativePath, 'Sketch.canvas')

    const tree = await sb.run(['notes', 'tree'])
    assert.match(tree.out, /Projects\//)
    assert.match(tree.out, /Beta_copy\.md/)
    assert.match(tree.out, /Sketch\.canvas/)

    // metadata follows a moved note
    await sb.json(['notes', 'tag', 'Beta', 'work'])
    await sb.json(['notes', 'mv', 'Beta', 'Projects/Renamed'])
    const meta = await sb.json<Array<{ relativePath: string; tag: string | null }>>(['notes', 'list'])
    assert.equal(meta.find((n) => n.relativePath === 'Projects/Renamed.md')?.tag, 'work')
  } finally {
    await sb.cleanup()
  }
})

test('notes mv/mkdir/canvas reject paths outside the vault and existing destinations', async () => {
  const sb = await sandbox()
  try {
    await sb.json(['notes', 'create', 'One', '--content', 'a'])
    await sb.json(['notes', 'create', 'Two', '--content', 'b'])
    assert.equal((await sb.run(['notes', 'mv', 'One', '../escape'])).code, EXIT_CODES.FORBIDDEN_PATH)
    assert.equal((await sb.run(['notes', 'mkdir', '../escape'])).code, EXIT_CODES.FORBIDDEN_PATH)
    assert.equal((await sb.run(['notes', 'canvas', 'x', '--dir', '../escape'])).code, EXIT_CODES.FORBIDDEN_PATH)
    assert.equal((await sb.run(['notes', 'mv', 'One', 'Two'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.equal((await sb.run(['notes', 'mv', 'Missing', 'Elsewhere'])).code, EXIT_CODES.NOT_FOUND)
  } finally {
    await sb.cleanup()
  }
})

test('notes delete: needs confirmation, defaults to vault trash, --permanent removes for good', async () => {
  const sb = await sandbox()
  try {
    await sb.json(['notes', 'create', 'Keep', '--content', 'k'])
    await sb.json(['notes', 'create', 'Trash Me', '--content', 't'])
    await sb.json(['notes', 'create', 'Gone', '--content', 'g'])
    await sb.json(['notes', 'mkdir', 'Folder'])
    await sb.json(['notes', 'create', 'Inner', '--dir', 'Folder', '--content', 'i'])

    // non-interactive without --yes is refused and nothing is deleted
    const refused = await sb.run(['notes', 'delete', 'Trash Me'], { isStdinTTY: false })
    assert.equal(refused.code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.match(refused.err, /--yes/)
    assert.equal(await exists(path.join(sb.vault, 'Trash Me.md')), true)

    const soft = await sb.json<{ permanent: boolean }>(['notes', 'delete', 'Trash Me', '--yes'])
    assert.equal(soft.permanent, false)
    assert.equal(await exists(path.join(sb.vault, 'Trash Me.md')), false)
    const trashed = await fs.readdir(path.join(sb.vault, '.writr', 'trash'))
    assert.equal(trashed.length, 1)
    assert.match(trashed[0], /Trash Me\.md$/)

    const hard = await sb.json<{ permanent: boolean }>(['notes', 'delete', 'Gone', '--yes', '--permanent'])
    assert.equal(hard.permanent, true)
    assert.equal((await fs.readdir(path.join(sb.vault, '.writr', 'trash'))).length, 1)

    // folders can be deleted too
    await sb.json(['notes', 'delete', 'Folder', '--yes'])
    assert.equal(await exists(path.join(sb.vault, 'Folder')), false)

    // trash is hidden from listing and search
    const names = (await sb.json<Array<{ relativePath: string }>>(['notes', 'list'])).map((n) => n.relativePath)
    assert.deepEqual(names, ['Keep.md'])
    assert.equal((await sb.run(['notes', 'delete', 'Nope', '--yes'])).code, EXIT_CODES.NOT_FOUND)
  } finally {
    await sb.cleanup()
  }
})

test('boards/tasks: rename-column, delete-column, tasks show', async () => {
  const sb = await sandbox()
  try {
    const task = await sb.json<{ card: { id: string } }>(['tasks', 'create', 'Write docs', '-c', 'done', '-p', 'high'])
    const renamed = await sb.json<{ title: string }>(['boards', 'rename-column', 'done', 'Finished'])
    assert.equal(renamed.title, 'Finished')

    const shown = await sb.json<{ columnTitle: string; card: { text: string; priority: string } }>(['tasks', 'show', task.card.id])
    assert.deepEqual([shown.columnTitle, shown.card.text, shown.card.priority], ['Finished', 'Write docs', 'high'])
    const byTitle = await sb.json<{ card: { id: string } }>(['tasks', 'show', 'Write docs'])
    assert.equal(byTitle.card.id, task.card.id)
    assert.equal((await sb.run(['tasks', 'show', 'nope'])).code, EXIT_CODES.NOT_FOUND)

    assert.equal((await sb.run(['boards', 'delete-column', 'Finished'], { isStdinTTY: false })).code, EXIT_CODES.USAGE_OR_VALIDATION)
    await sb.json(['boards', 'delete-column', 'Finished', '--yes'])
    assert.equal((await sb.json<unknown[]>(['tasks', 'list'])).length, 0)
  } finally {
    await sb.cleanup()
  }
})

test('config: set/get/list mask secrets, validate keys, unset', async () => {
  const sb = await sandbox()
  try {
    assert.equal((await sb.run(['config', 'set', 'bogus', 'x'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
    await sb.json(['config', 'set', 'ai.key', 'sk-secret-1234567890'])
    await sb.json(['config', 'set', 'ai.model', 'm/free'])
    await sb.json(['config', 'set', 'editor', 'nvim'])

    const masked = await sb.json<{ value: string }>(['config', 'get', 'ai.key'])
    assert.notEqual(masked.value, 'sk-secret-1234567890')
    assert.match(masked.value, /^sk-\.\.\.7890$/)
    assert.equal((await sb.json<{ value: string }>(['config', 'get', 'ai.key', '--reveal'])).value, 'sk-secret-1234567890')
    assert.equal((await sb.json<{ value: string }>(['config', 'get', 'ai.model'])).value, 'm/free')
    assert.equal((await sb.json<{ value: string }>(['config', 'get', 'editor'])).value, 'nvim')

    const list = await sb.json<{ settings: Array<{ key: string; value: string | null }> }>(['config', 'list'])
    assert.equal(list.settings.find((s) => s.key === 'ai.key')?.value, masked.value)
    assert.equal(list.settings.find((s) => s.key === 'editor')?.value, 'nvim')

    await sb.json(['config', 'unset', 'ai.key'])
    assert.equal((await sb.json<{ value: string | null }>(['config', 'get', 'ai.key'])).value, null)
    await sb.json(['config', 'unset', 'editor'])
    assert.equal((await sb.json<{ value: string | null }>(['config', 'get', 'editor'])).value, null)
  } finally {
    await sb.cleanup()
  }
})

test('completion: scripts cover resources and subcommands; unknown shells are rejected', async () => {
  const sb = await sandbox()
  try {
    const bash = await sb.run(['completion', 'bash'])
    assert.equal(bash.code, EXIT_CODES.OK)
    assert.match(bash.out, /complete -F _writr_complete writr/)
    assert.match(bash.out, /"notes"\|"note"\) opts="[^"]*\bmv\b/)
    assert.match(bash.out, /rename-column/)
    for (const shell of ['zsh', 'fish', 'powershell']) {
      const r = await sb.run(['completion', shell])
      assert.equal(r.code, EXIT_CODES.OK)
      assert.match(r.out, /notes/)
    }
    assert.equal((await sb.run(['completion', 'nushell'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
  } finally {
    await sb.cleanup()
  }
})

test('usage errors, --version --json and the TUI guard behave predictably', async () => {
  const sb = await sandbox()
  try {
    assert.equal((await sb.run(['bogus'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.equal((await sb.run(['notes', 'list', '--nope'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.equal((await sb.run(['notes', 'show'])).code, EXIT_CODES.USAGE_OR_VALIDATION)

    const help = await sb.run(['--help'])
    assert.equal(help.code, EXIT_CODES.OK)
    assert.match(help.out, /Usage: writr/)
    assert.match((await sb.run([])).out, /Usage: writr/)

    let launched = 0
    const launchTui = async () => {
      launched++
      return 0
    }
    const noTty = await sb.run(['tui'], { isStdinTTY: false, ...{ launchTui } } as never)
    assert.equal(noTty.code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.match(noTty.err, /interactive terminal/)
    assert.equal(launched, 0, 'the TUI must not start without a TTY')
  } finally {
    await sb.cleanup()
  }
})

test('ai: models and streaming run work against an OpenAI-compatible endpoint, with key/model resolution', async () => {
  const sb = await sandbox()
  const seen: Array<{ auth: string | undefined; body: { model: string; messages: Array<{ content: string }> } }> = []
  const server = http.createServer((req, res) => {
    if (req.url?.endsWith('/models')) {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: 'acme/model-a:free', name: 'Model A' }, { id: 'acme/paid', name: 'Paid' }] }))
      return
    }
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      seen.push({ auth: req.headers.authorization, body: JSON.parse(raw) })
      res.setHeader('content-type', 'text/event-stream')
      for (const piece of ['Hello', ', ', 'world']) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
      }
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const saved = { base: process.env.WRITR_AI_BASE_URL, key: process.env.OPENROUTER_API_KEY, model: process.env.WRITR_AI_MODEL }
  process.env.WRITR_AI_BASE_URL = baseUrl
  delete process.env.OPENROUTER_API_KEY
  delete process.env.WRITR_AI_MODEL
  try {
    const models = await sb.json<Array<{ id: string }>>(['ai', 'models'])
    assert.deepEqual(models.map((m) => m.id), ['acme/model-a:free'])

    // no key / no model -> clear usage errors
    assert.equal((await sb.run(['ai', 'run', 'summarize'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
    await sb.json(['config', 'set', 'ai.key', 'sk-from-config'])
    assert.equal((await sb.run(['ai', 'run', 'summarize'])).code, EXIT_CODES.USAGE_OR_VALIDATION)

    // streams chunks to stdout; context comes from --content
    const streamed = await sb.run(['ai', 'run', 'say hi', '--model', 'acme/model-a:free', '--content', 'ctx text'])
    assert.equal(streamed.code, EXIT_CODES.OK, streamed.err)
    assert.equal(streamed.out.replace(/\n/g, ''), 'Hello, world')
    assert.equal(seen[0].auth, 'Bearer sk-from-config')
    assert.equal(seen[0].body.model, 'acme/model-a:free')
    assert.match(seen[0].body.messages[1].content, /say hi[\s\S]*ctx text/)

    // env key wins over config; default model from config; --note + --append writes back to the note
    process.env.OPENROUTER_API_KEY = 'sk-from-env'
    await sb.json(['config', 'set', 'ai.model', 'acme/model-a:free'])
    await sb.json(['notes', 'create', 'Draft', '--content', 'Start'])
    const appended = await sb.json<{ text: string }>(['ai', 'run', 'continue', '--note', 'Draft', '--append'])
    assert.equal(appended.text, 'Hello, world')
    assert.equal(seen[1].auth, 'Bearer sk-from-env')
    assert.match(seen[1].body.messages[1].content, /Start/)
    assert.equal((await sb.run(['notes', 'show', 'Draft'])).out, 'Start\nHello, world\n')
    assert.equal((await sb.run(['ai', 'run', 'x', '--append'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
  } finally {
    for (const [k, v] of [['WRITR_AI_BASE_URL', saved.base], ['OPENROUTER_API_KEY', saved.key], ['WRITR_AI_MODEL', saved.model]] as const) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    await new Promise((resolve) => server.close(resolve))
    await sb.cleanup()
  }
})

// ---- real child processes -------------------------------------------------------------------------------

const BIN = fileURLToPath(new URL('../src/bin.js', import.meta.url))
const childEnv = (configDir: string) => ({ ...process.env, WRITR_CONFIG_DIR: configDir, NO_COLOR: '1' })

test('real process: piped stdin, --stdin and "--content -" feed note bodies', async () => {
  const sb = await sandbox()
  try {
    const base = ['-V', sb.vault]
    const piped = spawnSync(process.execPath, [BIN, ...base, 'notes', 'create', 'Piped'], { input: '# piped body\n', env: childEnv(sb.configDir), encoding: 'utf8' })
    assert.equal(piped.status, 0, piped.stderr)
    const explicit = spawnSync(process.execPath, [BIN, ...base, 'notes', 'create', 'Explicit', '--stdin'], { input: 'explicit body', env: childEnv(sb.configDir), encoding: 'utf8' })
    assert.equal(explicit.status, 0, explicit.stderr)
    const dash = spawnSync(process.execPath, [BIN, ...base, 'notes', 'append', 'Explicit', '--content', '-'], { input: ' + more', env: childEnv(sb.configDir), encoding: 'utf8' })
    assert.equal(dash.status, 0, dash.stderr)

    assert.equal(await fs.readFile(path.join(sb.vault, 'Piped.md'), 'utf8'), '# piped body\n')
    assert.equal(await fs.readFile(path.join(sb.vault, 'Explicit.md'), 'utf8'), 'explicit body\n + more')
    const version = spawnSync(process.execPath, [BIN, '--version', '--json'], { env: childEnv(sb.configDir), encoding: 'utf8' })
    assert.match(JSON.parse(version.stdout).version, /^\d+\.\d+\.\d+/)
    const tui = spawnSync(process.execPath, [BIN, 'tui'], { input: '', env: childEnv(sb.configDir), encoding: 'utf8' })
    assert.equal(tui.status, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.match(tui.stderr, /interactive terminal/)
  } finally {
    await sb.cleanup()
  }
})

test('real processes: concurrent writers never lose a committed Kanban or metadata update', async () => {
  const sb = await sandbox()
  try {
    await sb.json(['notes', 'create', 'Shared', '--content', 'x'])
    const jobs: string[][] = []
    for (let i = 0; i < 18; i++) jobs.push(['tasks', 'create', `task-${i}`, '--json'])
    for (let i = 0; i < 6; i++) jobs.push(['notes', 'tag', 'Shared', `tag-${i}`, '--json'])

    const results: Array<{ job: string[]; code: number }> = []
    let next = 0
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++]
        await new Promise<void>((resolve) => {
          const child = spawn(process.execPath, [BIN, '-V', sb.vault, ...job], { env: childEnv(sb.configDir), stdio: 'ignore' })
          child.on('exit', (code) => {
            results.push({ job, code: code ?? -1 })
            resolve()
          })
        })
      }
    }
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()])

    const codes = results.map((r) => r.code)
    assert.ok(codes.every((c) => c === 0 || c === EXIT_CODES.CONFLICT), `unexpected exit codes: ${codes.join(',')}`)
    // The invariant: every create that reported success is present - nothing is silently lost.
    const okTasks = results.filter((r) => r.job[0] === 'tasks' && r.code === 0).map((r) => r.job[2])
    const present = (await sb.json<Array<{ card: { text: string } }>>(['tasks', 'list'])).map((t) => t.card.text).sort()
    assert.deepEqual(present, okTasks.sort())
    // and contention is absorbed by retries rather than surfaced to the user
    assert.ok(codes.filter((c) => c !== 0).length <= 2, `too many conflicts: ${codes.join(',')}`)
    const tag = (await sb.json<{ tag: string | null }>(['notes', 'tag', 'Shared'])).tag
    assert.match(tag ?? '', /^tag-\d$/)
  } finally {
    await sb.cleanup()
  }
})

test('version constant matches package.json (release.mjs keeps them in sync)', async () => {
  const pkg = JSON.parse(await fs.readFile(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'))
  const { WRITR_VERSION } = await import('../src/version.js')
  assert.equal(WRITR_VERSION, pkg.version)
})

test('notes edit launches configured editor from config or --editor flag', async () => {
  const sb = await sandbox()
  try {
    await sb.json(['notes', 'create', 'Draft', '--content', 'Initial\n'])
    const scriptPath = path.join(sb.root, 'mock-nvim.mjs')
    await fs.writeFile(
      scriptPath,
      [
        "import fs from 'node:fs';",
        'const file = process.argv[2];',
        "fs.appendFileSync(file, `edited:${process.argv[3] ?? 'default'}\\n`, 'utf8');"
      ].join('\n'),
      'utf8'
    )

    await sb.json(['config', 'set', 'editor', `"${process.execPath}" "${scriptPath}"`])
    const fromConfig = await sb.run(['notes', 'edit', 'Draft', '--json'], { isStdinTTY: true })
    assert.equal(fromConfig.code, EXIT_CODES.OK)
    assert.equal(JSON.parse(fromConfig.out).saved, true)

    const fromFlag = await sb.run(
      ['notes', 'edit', 'Draft', '--editor', `"${process.execPath}" "${scriptPath}"`, '--json'],
      { isStdinTTY: true }
    )
    assert.equal(fromFlag.code, EXIT_CODES.OK)
    assert.equal(JSON.parse(fromFlag.out).saved, true)

    const shown = await sb.run(['notes', 'show', 'Draft'])
    assert.match(shown.out, /Initial\nedited:/)
  } finally {
    await sb.cleanup()
  }
})

test('CLI UX: --json errors include numeric exit code, typo suggestions, --vault=, and unknown flags exit 2', async () => {
  const sb = await sandbox()
  try {
    const unknown = await sb.run(['--bogus'])
    assert.equal(unknown.code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.match(unknown.err, /unknown option/)

    const unknownJson = await sb.run(['--bogus', '--json'])
    assert.equal(unknownJson.code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.deepEqual(JSON.parse(unknownJson.err).code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.match(JSON.parse(unknownJson.err).error, /unknown option/)

    const missingJson = await sb.run(['notes', 'show', 'DoesNotExist', '--json'])
    assert.equal(missingJson.code, EXIT_CODES.NOT_FOUND)
    assert.equal(JSON.parse(missingJson.err).code, EXIT_CODES.NOT_FOUND)

    const typo = await sb.run(['notez'])
    assert.equal(typo.code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.match(typo.err, /Did you mean/i)

    // --vault=<path> works without error
    const withEq = await sb.run([`--vault=${sb.vault}`, 'workspace', 'current'])
    assert.equal(withEq.code, EXIT_CODES.OK)
    assert.equal(withEq.out.trim(), sb.vault)

    // -v after -- is treated as a literal argument, not hijacked as top-level --version
    const subVersion = await sb.run(['notes', 'show', '--', '-v'])
    assert.equal(subVersion.code, EXIT_CODES.NOT_FOUND)
    assert.notEqual(subVersion.out.trim(), '3.3.0')
  } finally {
    await sb.cleanup()
  }
})

test('CLI filters and validation: notes list, search --limit, status/priority/position, boards delete confirmation', async () => {
  const sb = await sandbox()
  try {
    await sb.json(['notes', 'create', 'One', '--content', 'alpha beta match'])
    await sb.json(['notes', 'create', 'Two', '--content', 'alpha gamma match'])
    await sb.json(['notes', 'status', 'One', 'active'])
    await sb.json(['notes', 'tag', 'One', 'core'])
    await sb.json(['notes', 'pin', 'One'])

    const active = await sb.json<Array<{ relativePath: string }>>(['notes', 'list', '--status', 'active'])
    assert.deepEqual(active.map((n) => n.relativePath), ['One.md'])

    const tagged = await sb.json<Array<{ relativePath: string }>>(['notes', 'list', '--tag', 'core'])
    assert.deepEqual(tagged.map((n) => n.relativePath), ['One.md'])

    const pinned = await sb.json<Array<{ relativePath: string }>>(['notes', 'list', '--pinned'])
    assert.deepEqual(pinned.map((n) => n.relativePath), ['One.md'])

    const limited = await sb.json<Array<{ relativePath: string }>>(['notes', 'search', 'alpha', '--limit', '1'])
    assert.equal(limited.length, 1)
    assert.equal((await sb.run(['notes', 'search', 'alpha', '--limit', '0'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.equal((await sb.run(['notes', 'search', 'alpha', '--limit', 'abc'])).code, EXIT_CODES.USAGE_OR_VALIDATION)

    assert.equal((await sb.run(['notes', 'status', 'One', 'bogus'])).code, EXIT_CODES.USAGE_OR_VALIDATION)

    const task = await sb.json<{ card: { id: string } }>(['tasks', 'create', 'Check', '-p', 'high'])
    assert.equal((await sb.run(['tasks', 'create', 'Bad', '-p', 'urgent'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.equal((await sb.run(['tasks', 'move', task.card.id, '-c', 'done', '--position', '-1'])).code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.equal((await sb.run(['tasks', 'move', task.card.id, '-c', 'done', '--position', 'abc'])).code, EXIT_CODES.USAGE_OR_VALIDATION)

    const board = await sb.json<{ id: string }>(['boards', 'create', 'Temp'])
    assert.equal((await sb.run(['boards', 'delete', board.id], { isStdinTTY: false })).code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.equal((await sb.run(['boards', 'delete', board.id, '--yes'])).code, EXIT_CODES.OK)
  } finally {
    await sb.cleanup()
  }
})

test('CLI theme: ANSI-aware formatting, relative timestamps, and --no-color override', async () => {
  const { createTheme, shouldUseColor, stripAnsi, visibleLength } = await import('../src/cli/theme.js')
  const { formatTable, formatTimestamp } = await import('../src/cli/formatters.js')

  const savedForce = process.env.FORCE_COLOR
  const savedNoColor = process.env.NO_COLOR
  const savedTerm = process.env.TERM
  try {
    delete process.env.FORCE_COLOR
    delete process.env.NO_COLOR
    delete process.env.TERM
    assert.equal(shouldUseColor(true), true)
    assert.equal(shouldUseColor(false), false)
    assert.equal(shouldUseColor(true, true), false)
    process.env.NO_COLOR = '1'
    assert.equal(shouldUseColor(true), false)
    process.env.FORCE_COLOR = '1'
    assert.equal(shouldUseColor(false), true)
    assert.equal(shouldUseColor(true, true), false)
  } finally {
    if (savedForce === undefined) delete process.env.FORCE_COLOR
    else process.env.FORCE_COLOR = savedForce
    if (savedNoColor === undefined) delete process.env.NO_COLOR
    else process.env.NO_COLOR = savedNoColor
    if (savedTerm === undefined) delete process.env.TERM
    else process.env.TERM = savedTerm
  }

  const theme = createTheme(true)
  const colored = formatTable(
    ['NAME', 'STATUS'],
    [[theme.path('alpha.md'), theme.status('active')]],
    { theme }
  )
  const lines = colored.split('\n').map(stripAnsi)
  assert.equal(visibleLength(colored.split('\n')[1]), lines[1].length)
  assert.match(lines[1], /^─+ {2}─+$/)
  assert.equal(lines[2].startsWith('alpha.md  active'), true)

  const now = Date.parse('2026-12-19T12:00:00Z')
  assert.equal(formatTimestamp(now - 10_000, { relative: true, now }), 'just now')
  assert.equal(formatTimestamp(now - 5 * 60_000, { relative: true, now }), '5m ago')
  assert.equal(formatTimestamp(now - 2 * 3600_000, { relative: true, now }), '2h ago')
  assert.equal(formatTimestamp(now - 3 * 86400_000, { relative: true, now }), '3d ago')

  // --no-color strips ANSI even when io.isTTY is true
  const sb = await sandbox()
  try {
    await sb.json(['notes', 'create', 'Plain', '--content', '# Heading\nbody'])
    const out: string[] = []
    const code = await runCli(['--no-color', 'notes', 'show', 'Plain'], {
      configDir: sb.configDir,
      defaultRootDir: sb.vault,
      io: { stdout: (t) => out.push(t), stderr: () => {}, isTTY: true }
    })
    assert.equal(code, EXIT_CODES.OK)
    assert.equal(stripAnsi(out.join('\n')), out.join('\n'))
  } finally {
    await sb.cleanup()
  }
})

test('completion scripts skip value flags, include choice values, and scope fish subcommands', async () => {
  const sb = await sandbox()
  try {
    const bash = (await sb.run(['completion', 'bash'])).out
    assert.match(bash, /skip=1/)
    assert.match(bash, /-p\|--priority\) opts="low medium high"/)
    assert.match(bash, /"notes list"\|[^)]*\) opts="[^"]*--status/)

    const fish = (await sb.run(['completion', 'fish'])).out
    assert.match(fish, /__fish_seen_subcommand_from notes note; and not __fish_seen_subcommand_from/)
    assert.match(fish, /__fish_seen_subcommand_from notes note; and __fish_seen_subcommand_from list ls/)
    assert.match(fish, /-r -a 'low medium high'/)

    const ps = (await sb.run(['completion', 'powershell'])).out
    assert.match(ps, /\$valueFlags = @\(/)
    assert.match(ps, /\$optChoices = @\{/)
  } finally {
    await sb.cleanup()
  }
})

test('ai chat: non-TTY guard, context formatting, and slash commands (/help, /note, /model, /save, /append, /history, /clear, /exit)', async () => {
  const { createWritrContext } = await import('@writr/core')
  const { formatChatContext, handleSlashCommand } = await import('../src/cli/ai-chat.js')
  const { makeEnv } = await import('../src/cli/context.js')
  const sb = await sandbox()
  try {
    const nonTty = await sb.run(['ai', 'chat'], { isStdinTTY: false })
    assert.equal(nonTty.code, EXIT_CODES.USAGE_OR_VALIDATION)
    assert.match(nonTty.err, /requires a TTY/i)

    await sb.json(['notes', 'create', 'ContextNote', '--content', 'Initial note body'])
    const openVault = async <T,>(fn: (ctx: Awaited<ReturnType<typeof createWritrContext>>) => Promise<T>) => {
      const ctx = await createWritrContext({ configDir: sb.configDir, defaultRootDir: sb.vault, enableWatcher: false })
      try {
        return await fn(ctx)
      } finally {
        ctx.close()
      }
    }
    const env = makeEnv({ configDir: sb.configDir, defaultRootDir: sb.vault, io: { stdout: () => {}, stderr: () => {}, isTTY: false } })
    const state: import('../src/cli/ai-chat.js').ChatState = {
      model: 'acme/a:free',
      systemPrompt: 'Be concise.',
      note: null,
      history: [],
      lastAssistantReply: null
    }

    assert.match((await handleSlashCommand('/help', state, env, openVault)).output ?? '', /\/save/)
    assert.match((await handleSlashCommand('/model acme/b:free', state, env, openVault)).output ?? '', /acme\/b:free/)
    assert.equal(state.model, 'acme/b:free')

    assert.match((await handleSlashCommand('/note ContextNote', state, env, openVault)).output ?? '', /ContextNote\.md/)
    assert.equal(state.note?.relativePath, 'ContextNote.md')

    state.history.push({ role: 'user', text: 'Summarize' }, { role: 'assistant', text: 'Short summary' })
    state.lastAssistantReply = 'Short summary'

    const formatted = formatChatContext(state)
    assert.match(formatted, /Be concise\./)
    assert.match(formatted, /Initial note body/)
    assert.match(formatted, /User: Summarize/)
    assert.match(formatted, /Assistant: Short summary/)

    assert.match((await handleSlashCommand('/history', state, env, openVault)).output ?? '', /1 prompt, 1 reply/)
    assert.match((await handleSlashCommand('/save Summary Note', state, env, openVault)).output ?? '', /Summary Note\.md/)
    assert.match((await handleSlashCommand('/append', state, env, openVault)).output ?? '', /Appended/)
    assert.equal((await sb.run(['notes', 'show', 'ContextNote'])).out, 'Initial note body\nShort summary\n')

    assert.match((await handleSlashCommand('/clear', state, env, openVault)).output ?? '', /cleared/)
    assert.equal(state.history.length, 0)
    assert.equal(state.lastAssistantReply, null)

    assert.match((await handleSlashCommand('/nope', state, env, openVault)).output ?? '', /Unknown command/)
    assert.equal((await handleSlashCommand('/exit', state, env, openVault)).exit, true)
  } finally {
    await sb.cleanup()
  }
})
