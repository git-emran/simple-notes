import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createDefaultKanbanState,
  getFirstLine,
  getTodoStats,
  normalizeKanbanState,
  normalizeVaultMetadataState,
  remapVaultMetadataKeys,
  toLocalDateFileName
} from '../src/domain'

test('getTodoStats counts markdown checkboxes accurately', () => {
  const md = [
    '# Tasks',
    '- [ ] Unchecked 1',
    '  * [x] Checked lower',
    '- [X] Checked upper',
    '- Normal list item'
  ].join('\n')

  assert.deepEqual(getTodoStats(md), { todoTotal: 3, todoCompleted: 2 })
})

test('getFirstLine skips YAML frontmatter and strips heading hashes', () => {
  const md = ['---', 'title: Foo', 'tags: test', '---', '', '### Hello World', 'Body text'].join(
    '\n'
  )
  assert.equal(getFirstLine(md), 'Hello World')
})

test('toLocalDateFileName formats ordinal date suffix correctly', () => {
  assert.equal(toLocalDateFileName(new Date(2026, 0, 1)), '1st January-2026.md')
  assert.equal(toLocalDateFileName(new Date(2026, 0, 2)), '2nd January-2026.md')
  assert.equal(toLocalDateFileName(new Date(2026, 0, 3)), '3rd January-2026.md')
  assert.equal(toLocalDateFileName(new Date(2026, 0, 11)), '11th January-2026.md')
  assert.equal(toLocalDateFileName(new Date(2026, 11, 22)), '22nd December-2026.md')
})

test('normalizeKanbanState preserves valid state and migrates legacy column-only shape', () => {
  const base = createDefaultKanbanState()
  const roundTrip = normalizeKanbanState(base)
  assert.equal(roundTrip.workspaces.length, 1)
  assert.equal(roundTrip.workspaces[0].columns.length, 3)

  const legacy = {
    columns: [
      { id: 'col-todo', title: 'Todo', cards: [{ id: 'c1', text: 'Task 1' }] },
      { id: 'col-doing', title: 'Doing', cards: [] }
    ]
  }
  const migrated = normalizeKanbanState(legacy)
  assert.equal(migrated.workspaces.length, 1)
  assert.equal(migrated.workspaces[0].columns[0].title, 'To-do')
  assert.equal(migrated.workspaces[0].columns[1].title, 'In-progress')
  assert.equal(migrated.workspaces[0].columns[0].cards[0].priority, 'low')
})

test('normalizeVaultMetadataState filters invalid statuses and remaps folder moves', () => {
  const normalized = normalizeVaultMetadataState({
    statuses: { 'work/a.md': 'active', 'work/bad.md': 'invalid-status' },
    tags: { 'work/a.md': 'urgent' },
    pinned: ['work/a.md', 'other.md']
  })
  assert.deepEqual(normalized.statuses, { 'work/a.md': 'active' })

  const remapped = remapVaultMetadataKeys(normalized, 'work', 'archive/work')
  assert.deepEqual(remapped.statuses, { 'archive/work/a.md': 'active' })
  assert.deepEqual(remapped.tags, { 'archive/work/a.md': 'urgent' })
  assert.deepEqual(remapped.pinned, ['archive/work/a.md', 'other.md'])
})
