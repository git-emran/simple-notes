/* eslint-disable no-console */
// Compiles the single-file bundle (dist/writr.mjs) into a native executable with Bun.
// Env: OUT_FILE (output path), BUN_TARGET (e.g. bun-linux-arm64), BUN_EXE (bun binary).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const bundle = path.resolve('dist', 'writr.mjs')
if (!fs.existsSync(bundle)) {
  console.error('dist/writr.mjs not found. Run `npm run build:bundle` first.')
  process.exit(1)
}

const outBinary = process.env.OUT_FILE
  ? path.resolve(process.env.OUT_FILE)
  : path.resolve('dist', process.platform === 'win32' ? 'writr.exe' : 'writr')

const args = ['build', bundle, '--compile', '--minify', '--outfile', outBinary]
if (process.env.BUN_TARGET?.trim()) args.push('--target', process.env.BUN_TARGET.trim())

const bunExe = process.env.BUN_EXE || 'bun'
const res = spawnSync(bunExe, args, { stdio: 'inherit' })
if (res.status !== 0) process.exit(res.status ?? 1)
console.log(`compiled ${path.relative(process.cwd(), outBinary)}`)
