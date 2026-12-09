import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createWritrContext } from '../src'

const makeTempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'writr-core-search-'))

test('SearchService finds notes by title, content snippet, status, and tag', async () => {
  const tmpRoot = await makeTempDir()
  const vaultDir = path.join(tmpRoot, 'vault')
  const configDir = path.join(tmpRoot, 'config')

  const ctx = await createWritrContext({ configDir, defaultRootDir: vaultDir })
  try {
    const n1 = await ctx.notesService.createNote({
      name: 'Architecture',
      content: '# Architecture\nShared typescript core design.\nLine 3 details.'
    })
    const n2 = await ctx.notesService.createNote({
      name: 'TypeScript Notes',
      content: '# TS\nStrict types help refactoring.'
    })

    await ctx.notesService.setNoteStatus(n1.path, 'active')
    await ctx.notesService.setNoteTag(n1.path, 'design, core')
    await ctx.notesService.setNoteStatus(n2.path, 'completed')

    // Query matches both title (higher score) and content snippet
    const matches = await ctx.searchService.searchNotes({ query: 'typescript' })
    assert.equal(matches.length, 2)
    assert.equal(matches[0].title, 'TypeScript Notes')
    assert.equal(matches[1].title, 'Architecture')
    assert.equal(matches[1].lineNumber, 2)
    assert.match(matches[1].snippet ?? '', /Shared typescript core design/)

    // Filter by status & tag
    const filtered = await ctx.searchService.searchNotes({
      query: '',
      status: 'active',
      tag: 'core'
    })
    assert.equal(filtered.length, 1)
    assert.equal(filtered[0].title, 'Architecture')
  } finally {
    ctx.close()
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})
