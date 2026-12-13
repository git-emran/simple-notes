/* eslint-disable no-console */
// End-to-end smoke test of an installed/compiled `writr` executable.
//   node scripts/smoke.mjs <executable> [extra leading args...]
// Exercises real commands against a throw-away vault, so it catches packaging problems
// (missing files, broken bundling) that unit tests cannot.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const [exe, ...lead] = process.argv.slice(2)
if (!exe) {
  console.error('Usage: node scripts/smoke.mjs <executable> [leading args...]')
  process.exit(2)
}

const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'writr-smoke-'))
const vault = path.join(tmp, 'vault')
const env = { ...process.env, WRITR_CONFIG_DIR: path.join(tmp, 'config'), NO_COLOR: '1' }
delete env.OPENROUTER_API_KEY

const run = (args, input = '') => {
  const r = spawnSync(exe, [...lead, '-V', vault, ...args], { env, input, encoding: 'utf8' })
  if (r.error) throw r.error
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const json = (args) => {
  const r = run([...args, '--json'])
  assert.equal(r.code, 0, `${args.join(' ')} exited ${r.code}: ${r.err}`)
  return JSON.parse(r.out)
}
let step = 0
const check = (name, fn) => {
  fn()
  console.log(`ok ${++step} - ${name}`)
}

try {
  check('--version matches package.json', () => {
    const r = spawnSync(exe, [...lead, '--version'], { env, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stdout.trim(), pkg.version)
  })
  check('notes create / list / show', () => {
    json(['notes', 'create', 'Smoke Note', '--content', '# smoke'])
    assert.deepEqual(json(['notes', 'list']).map((n) => n.relativePath), ['Smoke Note.md'])
    assert.equal(run(['notes', 'show', 'Smoke Note']).out.trim(), '# smoke')
  })
  check('piped stdin body', () => {
    assert.equal(run(['notes', 'create', 'Piped'], 'from a pipe').code, 0)
    assert.equal(run(['notes', 'show', 'Piped']).out.trim(), 'from a pipe')
  })
  check('mkdir / mv / tag / search', () => {
    json(['notes', 'mkdir', 'Archive'])
    json(['notes', 'mv', 'Smoke Note', 'Archive'])
    json(['notes', 'tag', 'Smoke Note', 'smoke'])
    assert.equal(json(['notes', 'search', 'smoke']).length >= 1, true)
  })
  check('kanban tasks', () => {
    const t = json(['tasks', 'create', 'Smoke task', '-p', 'high'])
    json(['tasks', 'move', t.card.id, '--column', 'done'])
    assert.equal(json(['tasks', 'list']).length, 1)
  })
  check('soft delete needs --yes and lands in .writr/trash', () => {
    assert.equal(run(['notes', 'delete', 'Piped'], '').code, 2)
    json(['notes', 'delete', 'Piped', '--yes'])
    assert.equal(fs.readdirSync(path.join(vault, '.writr', 'trash')).length, 1)
  })
  check('completion + help', () => {
    assert.match(run(['completion', 'bash']).out, /complete -F _writr_complete writr/)
    assert.match(run(['--help']).out, /Usage: writr/)
  })
  check('tui refuses to start without a terminal', () => {
    const r = run(['tui'])
    assert.equal(r.code, 2)
    assert.match(r.err, /interactive terminal/)
  })
  console.log(`\nsmoke passed (${step} checks) for ${exe}`)
} catch (error) {
  console.error(`\nsmoke FAILED after ${step} checks:`, error)
  process.exitCode = 1
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
