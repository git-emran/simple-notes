/* eslint-disable no-console */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const tscBin = path.resolve('node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
const binFile = path.resolve('apps', 'terminal', 'dist', 'bin.js')

function ensureBinExecutable() {
  if (process.platform === 'win32') return
  try {
    if (fs.existsSync(binFile)) fs.chmodSync(binFile, 0o755)
  } catch {
    // ignore
  }
}

function startWatch(label, tsconfigPath, onCompiled) {
  const child = spawn(
    tscBin,
    ['-p', tsconfigPath, '--watch', '--preserveWatchOutput'],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32'
    }
  )

  const prefix = (stream, chunk) => {
    const text = chunk.toString()
    if (onCompiled && text.includes('Watching for file changes')) {
      onCompiled()
    }
    const lines = text.split(/\r?\n/)
    for (const line of lines) {
      if (line.trim()) {
        stream.write(`[${label}] ${line}\n`)
      }
    }
  }

  child.stdout.on('data', (chunk) => prefix(process.stdout, chunk))
  child.stderr.on('data', (chunk) => prefix(process.stderr, chunk))
  return child
}

console.log('Watching @writr/core and @writr/terminal for changes...')
console.log('Run `npm run writr` in another terminal to launch CLI/TUI, or `npm run dev` for Electron.')

const coreProc = startWatch('core', 'packages/core/tsconfig.json')
const termProc = startWatch('terminal', 'apps/terminal/tsconfig.json', ensureBinExecutable)

const shutdown = () => {
  coreProc.kill('SIGTERM')
  termProc.kill('SIGTERM')
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
