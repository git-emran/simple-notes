import fs from 'node:fs/promises'
import path from 'node:path'
import { createWritrContext, WRITR_META_DIR_NAME, type WritrContext } from '@writr/core'
import type { Command } from '@commander-js/extra-typings'
import { defaultOutputWriter, formatJson, type OutputWriter } from './formatters.js'
import { createTheme, shouldUseColor, type Theme } from './theme.js'

export interface CliRuntimeOptions {
  io?: OutputWriter
  configDir?: string
  defaultRootDir?: string
  vaultOverride?: string
  stdinText?: string
  isStdinTTY?: boolean
  isStdoutTTY?: boolean
  launchTui?: (options: { configDir?: string; vaultOverride?: string }) => Promise<number>
}

/** Any commander command; the typed generics are irrelevant to the shared helpers. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyCommand = Command<any, any, any>

export interface CliEnv {
  io: OutputWriter
  theme: Theme
  runtime: CliRuntimeOptions
}

export interface GlobalOptions {
  json: boolean
  vault?: string
  yes: boolean
  color?: boolean
}

export function makeEnv(runtime: CliRuntimeOptions, noColorFlag = false): CliEnv {
  const io = runtime.io ?? defaultOutputWriter(noColorFlag)
  const colorEnabled = shouldUseColor(io.isTTY, noColorFlag)
  return { io, theme: createTheme(colorEnabled), runtime }
}

export function globalsOf(cmd: AnyCommand): GlobalOptions {
  const o = cmd.optsWithGlobals() as Partial<GlobalOptions>
  return { json: Boolean(o.json), vault: o.vault, yes: Boolean(o.yes), color: o.color }
}

/** Prints a result: JSON when --json, otherwise the human-readable string. */
export function emit(env: CliEnv, g: GlobalOptions, jsonPayload: unknown, human: string | (() => string)): void {
  if (g.json) env.io.stdout(formatJson(jsonPayload))
  else env.io.stdout(typeof human === 'function' ? human() : human)
}

/** Opens the shared core context for one command and always closes it afterwards. */
export async function withContext<T>(
  cmd: AnyCommand,
  env: CliEnv,
  fn: (ctx: WritrContext, g: GlobalOptions) => Promise<T>
): Promise<T> {
  const g = globalsOf(cmd)
  let vaultRoot = ''
  const ctx = await createWritrContext({
    configDir: env.runtime.configDir,
    defaultRootDir: env.runtime.defaultRootDir,
    vaultOverride: g.vault ?? env.runtime.vaultOverride,
    enableWatcher: false,
    // The CLI has no OS-trash dependency: "soft delete" moves items into <vault>/.writr/trash.
    trashHandler: (target) => moveToVaultTrash(vaultRoot, target)
  })
  vaultRoot = ctx.workspaceService.getRootDir()
  try {
    return await fn(ctx, g)
  } finally {
    ctx.close()
  }
}

/** Moves a file or folder to `<vault>/.writr/trash/<timestamp>-<name>` (hidden from the note tree). */
export async function moveToVaultTrash(vaultRoot: string, target: string): Promise<void> {
  const trashDir = path.join(vaultRoot, WRITR_META_DIR_NAME, 'trash')
  await fs.mkdir(trashDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const dest = path.join(trashDir, `${stamp}-${path.basename(target)}`)
  try {
    await fs.rename(target, dest)
  } catch (error) {
    if ((error as { code?: string }).code !== 'EXDEV') throw error
    await fs.cp(target, dest, { recursive: true })
    await fs.rm(target, { recursive: true, force: true })
  }
}
