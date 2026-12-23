import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import type { ReadStream as TtyReadStream, WriteStream as TtyWriteStream } from 'node:tty'
import test from 'node:test'
import React from 'react'
import { render } from 'ink'
import { createWritrContext } from '@writr/core'
import { WritrTuiApp } from '../src/tui/app.js'
import { resolveEditorCommand, runExternalEditorOnFile } from '../src/tui/editor.js'
import { createKeybindingMap } from '../src/tui/keybindings.js'

const makeTempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'writr-tui-test-'))

function createMockStreams(columns = 100, rows = 28) {
  const frames: string[] = []
  const outStream = new PassThrough()
  const stdout = Object.assign(outStream, {
    columns,
    rows,
    isTTY: false,
    write: (chunk: string | Uint8Array) => {
      frames.push(chunk.toString())
      return true
    }
  }) as unknown as TtyWriteStream

  const inStream = new PassThrough()
  const stdin = Object.assign(inStream, {
    isTTY: true,
    setRawMode: () => {},
    ref: () => inStream,
    unref: () => inStream
  }) as unknown as TtyReadStream

  return {
    stdout,
    stdin,
    sendKey: (key: string) => {
      inStream.push(key)
    },
    output: () => frames.join(''),
    mark: () => frames.length,
    outputSince: (index: number) => frames.slice(index).join('')
  }
}

const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms))

async function waitForOutput(
  getOutput: () => string,
  pattern: RegExp,
  timeoutMs = 1500
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const out = getOutput()
    if (pattern.test(out)) return out
    await tick(15)
  }
  const finalOut = getOutput()
  assert.match(finalOut, pattern)
  return finalOut
}

test('WritrTuiApp renders Notes without pane borders, supports r-to-read, Command Palette without shift, switches views, and quits', async () => {
  const tmpRoot = await makeTempDir()
  const configDir = path.join(tmpRoot, 'config')
  const vaultDir = path.join(tmpRoot, 'vault')

  const ctx = await createWritrContext({ configDir, defaultRootDir: vaultDir })
  await ctx.notesService.createNote({
    name: 'Hello TUI',
    content:
      '# Hello TUI\nTerminal Markdown content with a very long line that should wrap cleanly inside the reader pane without breaking any separator border characters.'
  })
  await ctx.boardsService.createTask({
    text: 'Ship TUI tests',
    priority: 'high'
  })

  const streams = createMockStreams(100, 28)
  const bindings = createKeybindingMap()

  const instance = render(React.createElement(WritrTuiApp, { ctx, initialBindings: bindings }), {
    stdout: streams.stdout,
    stdin: streams.stdin,
    debug: true,
    exitOnCtrlC: false
  })

  try {
    await waitForOutput(streams.output, /Hello TUI\.md/)
    const initialOut = await waitForOutput(streams.output, /Terminal Markdown content/)
    assert.match(initialOut, /Notes \(1\)/)

    // Press 'r' to enter full-pane Reading Mode (sidebar hides)
    let mark = streams.mark()
    streams.sendKey('r')
    await waitForOutput(() => streams.outputSince(mark), /Esc\/r:back/)

    // Press 'r' again to return to split browser
    mark = streams.mark()
    streams.sendKey('r')
    await waitForOutput(() => streams.outputSince(mark), /r:read/)

    // Open Command Palette (':') and filter to zero matches without crashing or shifting
    mark = streams.mark()
    streams.sendKey(':')
    await waitForOutput(() => streams.outputSince(mark), /Command Palette/)
    mark = streams.mark()
    streams.sendKey('zzzznonexistent')
    await waitForOutput(() => streams.outputSince(mark), /No matching commands/)
    streams.sendKey('\x1b')
    await tick(40)

    // Switch to Kanban view (key '2')
    mark = streams.mark()
    streams.sendKey('2')
    const kanbanOut = await waitForOutput(() => streams.outputSince(mark), /Ship TUI tests/)
    assert.match(kanbanOut, /○ Ship TUI tests/)

    // Open Help overlay (key '?')
    mark = streams.mark()
    streams.sendKey('?')
    const helpOut = await waitForOutput(() => streams.outputSince(mark), /Keyboard Shortcuts/)
    assert.match(helpOut, /Read selected note/)
    streams.sendKey('?')
    await tick(40)

    // Switch to Workspaces view (key '3')
    mark = streams.mark()
    streams.sendKey('3')
    const wsOut = await waitForOutput(() => streams.outputSince(mark), /◆ Workspaces/)
    assert.match(wsOut, /active/)

    // Switch to Search view (key '4')
    mark = streams.mark()
    streams.sendKey('4')
    const searchOut = await waitForOutput(() => streams.outputSince(mark), /◆ Search Notes/)
    assert.match(searchOut, /match/)

    // Use Ctrl+P Command Palette from Search view to switch back to Notes, then quit
    mark = streams.mark()
    streams.sendKey('\x10')
    await waitForOutput(() => streams.outputSince(mark), /Command Palette/)
    streams.sendKey('Notes Browser')
    await tick(40)
    streams.sendKey('\r')
    await waitForOutput(() => streams.outputSince(mark), /Notes \(1\)/)

    // Pressing 'q' opens quit confirmation; 'n' cancels and returns to Notes
    mark = streams.mark()
    streams.sendKey('q')
    await waitForOutput(() => streams.outputSince(mark), /Quit Writr\?/)
    mark = streams.mark()
    streams.sendKey('n')
    await waitForOutput(() => streams.outputSince(mark), /Notes \(1\)/)

    // Confirm quit with 'q' followed by 'y'
    mark = streams.mark()
    streams.sendKey('q')
    await waitForOutput(() => streams.outputSince(mark), /Quit Writr\?/)
    streams.sendKey('y')
    await Promise.race([
      instance.waitUntilExit(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('TUI did not exit on q -> y')), 2000))
    ])
  } finally {
    instance.unmount()
    ctx.close()
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})

test('runExternalEditorOnFile executes configured editor script and reads saved changes reliably', async () => {
  const tmpRoot = await makeTempDir()
  const notePath = path.join(tmpRoot, 'edit-me.md')
  const scriptPath = path.join(tmpRoot, 'mock-editor.mjs')

  try {
    await fs.writeFile(notePath, 'Original body\n', 'utf8')
    await fs.writeFile(
      scriptPath,
      [
        "import fs from 'node:fs';",
        'const file = process.argv[2];',
        "fs.appendFileSync(file, 'Edited in external $EDITOR\\n', 'utf8');"
      ].join('\n'),
      'utf8'
    )

    const result = await runExternalEditorOnFile(notePath, {
      editorCmd: `${process.execPath} "${scriptPath}"`
    })
    assert.equal(result.exitCode, 0)
    assert.equal(result.saved, true)
    assert.equal(result.unchanged, false)
    assert.match(result.content, /Edited in external \$EDITOR/)
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})

test(
  'resolveEditorCommand prefers nvim over vi when executable on PATH',
  { skip: process.platform === 'win32' },
  async () => {
    const tmpRoot = await makeTempDir()
    const binDir = path.join(tmpRoot, 'bin')
    const emptyBinDir = path.join(tmpRoot, 'empty-bin')

    try {
      await fs.mkdir(binDir, { recursive: true })
      await fs.mkdir(emptyBinDir, { recursive: true })

      const fakeNvim = path.join(binDir, 'nvim')
      await fs.writeFile(fakeNvim, '#!/bin/sh\nexit 0\n', 'utf8')
      await fs.chmod(fakeNvim, 0o755)

      // With nvim on PATH and no env/config override -> nvim
      assert.equal(
        resolveEditorCommand({ env: { PATH: binDir }, platform: 'darwin' }),
        'nvim'
      )

      // Without nvim on PATH -> falls back to vi/vim/nano (POSIX) or notepad (Windows)
      assert.equal(
        resolveEditorCommand({ env: { PATH: emptyBinDir }, platform: 'linux' }),
        'vi'
      )
      assert.equal(
        resolveEditorCommand({ env: { PATH: emptyBinDir }, platform: 'win32' }),
        'notepad'
      )

      // Non-executable file or directory named nvim on PATH is ignored and falls back
      const nonExecDir = path.join(tmpRoot, 'non-exec-bin')
      const dirNamedNvim = path.join(nonExecDir, 'nvim')
      await fs.mkdir(dirNamedNvim, { recursive: true })
      const nanoBin = path.join(nonExecDir, 'nano')
      await fs.writeFile(nanoBin, '#!/bin/sh\nexit 0\n', 'utf8')
      await fs.chmod(nanoBin, 0o755)
      assert.equal(
        resolveEditorCommand({ env: { PATH: nonExecDir, EDITOR: '   ' }, platform: 'linux' }),
        'nano'
      )

      const nonExecFileDir = path.join(tmpRoot, 'non-exec-file-bin')
      await fs.mkdir(nonExecFileDir, { recursive: true })
      await fs.writeFile(path.join(nonExecFileDir, 'nvim'), '#!/bin/sh\n', 'utf8')
      await fs.chmod(path.join(nonExecFileDir, 'nvim'), 0o644)
      const viBin = path.join(nonExecFileDir, 'vi')
      await fs.writeFile(viBin, '#!/bin/sh\nexit 0\n', 'utf8')
      await fs.chmod(viBin, 0o755)
      assert.equal(
        resolveEditorCommand({ env: { PATH: nonExecFileDir }, platform: 'darwin' }),
        'vi'
      )
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true })
    }
  }
)

test('runExternalEditorOnFile handles missing editor without touching the file', async () => {
  const tmpRoot = await makeTempDir()
  const missingNote = path.join(tmpRoot, 'untouched.md')

  try {
    await fs.writeFile(missingNote, 'Keep me\n', 'utf8')
    const missingResult = await runExternalEditorOnFile(missingNote, {
      editorCmd: 'definitely-nonexistent-writr-editor-binary'
    })
    assert.equal(missingResult.saved, false)
    assert.equal(missingResult.unchanged, true)
    assert.equal(missingResult.content, 'Keep me\n')
    if (process.platform === 'win32') {
      assert.equal(missingResult.error, undefined)
      assert.equal(missingResult.exitCode, 1)
    } else {
      assert.match(missingResult.error ?? '', /not found/)
    }
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})

test('resolveEditorCommand respects config and environment precedence', async () => {
  const tmpRoot = await makeTempDir()
  const binDir = path.join(tmpRoot, 'bin')

  try {
    await fs.mkdir(binDir, { recursive: true })
    const fakeNvim = path.join(binDir, 'nvim')
    await fs.writeFile(fakeNvim, '#!/bin/sh\nexit 0\n', 'utf8')
    await fs.chmod(fakeNvim, 0o755)

    // Precedence: configEditor > VISUAL > EDITOR > nvim
    assert.equal(
      resolveEditorCommand({ env: { PATH: binDir, EDITOR: 'nano' }, platform: 'darwin' }),
      'nano'
    )
    assert.equal(
      resolveEditorCommand({
        env: { PATH: binDir, VISUAL: 'code -w', EDITOR: 'nano' },
        platform: 'darwin'
      }),
      'code -w'
    )
    assert.equal(
      resolveEditorCommand({
        configEditor: 'nvim -u NONE',
        env: { PATH: binDir, VISUAL: 'code -w', EDITOR: 'vim' },
        platform: 'darwin'
      }),
      'nvim -u NONE'
    )
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})
