/* eslint-disable no-console */
// Fails if the CLI bundle or the npm tarball contains desktop-only dependencies.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const FORBIDDEN = ['electron', 'electron-updater', 'node-pty', '@codemirror', '@xterm', '@univerjs', '@excalidraw', 'react-dom']
const problems = []

const metaPath = path.resolve('dist', 'bundle-meta.json')
if (!fs.existsSync(metaPath)) {
  console.error('dist/bundle-meta.json missing. Run `npm run build:bundle` first.')
  process.exit(1)
}
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
for (const input of Object.keys(meta.inputs)) {
  const m = input.replace(/\\/g, '/').match(/node_modules\/((?:@[^/]+\/)?[^/]+)/g)
  if (!m) continue
  const pkg = m[m.length - 1].replace('node_modules/', '')
  if (FORBIDDEN.some((f) => pkg === f || pkg.startsWith(`${f}/`))) problems.push(`bundle input: ${pkg} (${input})`)
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const packRaw = execFileSync(npmCmd, ['pack', '--dry-run', '--json'], { encoding: 'utf8', shell: process.platform === 'win32' })
const [pack] = JSON.parse(packRaw)
const files = pack.files.map((f) => f.path)
for (const required of ['dist/writr.mjs', 'package.json']) {
  if (!files.includes(required)) problems.push(`tarball is missing ${required}`)
}
for (const f of files) {
  if (f.startsWith('src/') || f.startsWith('test/') || f.startsWith('node_modules/')) problems.push(`tarball contains ${f}`)
}
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
if (Object.keys(pkg.dependencies ?? {}).length > 0) problems.push(`runtime dependencies declared: ${Object.keys(pkg.dependencies).join(', ')}`)

if (problems.length) {
  console.error('Bundle check FAILED:\n - ' + problems.join('\n - '))
  process.exit(1)
}
console.log(`Bundle check OK (${files.length} files in tarball, ${Object.keys(meta.inputs).length} bundled modules, no desktop-only deps).`)
