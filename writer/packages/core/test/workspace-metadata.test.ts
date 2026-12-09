import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createWritrContext } from '../src'

const makeTempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'writr-core-ws-'))

test('WorkspaceService preserves legacy vault-config.json format and supports multi-workspace switching', async () => {
  const tmpRoot = await makeTempDir()
  const configDir = path.join(tmpRoot, 'config')
  const defaultVault = path.join(tmpRoot, 'default-vault')
  const workVault = path.join(tmpRoot, 'work-vault')
  await fs.mkdir(defaultVault, { recursive: true })
  await fs.mkdir(workVault, { recursive: true })

  // Seed legacy Electron vault-config.json
  await fs.mkdir(configDir, { recursive: true })
  await fs.writeFile(
    path.join(configDir, 'vault-config.json'),
    JSON.stringify({ customVaultPath: workVault })
  )

  const ctx = await createWritrContext({ configDir, defaultRootDir: defaultVault })
  try {
    assert.equal(ctx.workspaceService.getRootDir(), path.resolve(workVault))

    const personalVault = path.join(tmpRoot, 'personal-vault')
    await ctx.workspaceService.addWorkspace('personal', personalVault)

    const switched = await ctx.workspaceService.switchWorkspace('personal')
    assert.equal(switched.path, path.resolve(personalVault))
    assert.equal(ctx.notesService.getRootDir(), path.resolve(personalVault))

    // Reset returns to default vault
    await ctx.workspaceService.resetVaultDirectory()
    assert.equal(ctx.workspaceService.getRootDir(), path.resolve(defaultVault))

    const list = await ctx.workspaceService.listWorkspaces()
    assert.ok(list.some((w) => w.name === 'default' && w.active))
    assert.ok(list.some((w) => w.name === 'personal' && !w.active))
  } finally {
    ctx.close()
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
})
