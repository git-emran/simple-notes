import { spawnSync } from 'node:child_process'
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

export interface ExternalEditorResult {
  saved: boolean
  exitCode: number | null
  content: string
  unchanged: boolean
  error?: string
}

export type EditorEnv = Record<string, string | undefined>
export type EditorPlatform = typeof process.platform

export interface ResolveEditorOptions {
  configEditor?: string
  env?: EditorEnv
  platform?: EditorPlatform
}

function isExecutableFile(candidate: string, platform: EditorPlatform): boolean {
  try {
    const stat = fsSync.statSync(candidate)
    if (!stat.isFile()) return false
    if (platform === 'win32') return true
    fsSync.accessSync(candidate, fsSync.constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function isCommandOnPath(
  command: string,
  env: EditorEnv = process.env,
  platform: EditorPlatform = process.platform
): boolean {
  const pathValue = env.PATH ?? (platform === 'win32' ? env.Path : undefined) ?? ''
  if (!pathValue) return false

  const delimiter = platform === 'win32' ? ';' : ':'
  const pathMod = platform === 'win32' ? path.win32 : path.posix
  const dirs = pathValue.split(delimiter).filter(Boolean)

  if (platform === 'win32') {
    const hasExt = pathMod.extname(command) !== ''
    const exts = hasExt
      ? ['']
      : (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD')
          .split(';')
          .map((ext) => ext.trim())
          .filter(Boolean)
    return dirs.some((dir) => exts.some((ext) => isExecutableFile(pathMod.join(dir, `${command}${ext}`), platform)))
  }

  return dirs.some((dir) => isExecutableFile(pathMod.join(dir, command), platform))
}

const POSIX_EDITOR_CANDIDATES = ['nvim', 'vim', 'vi', 'nano'] as const
const WIN32_EDITOR_CANDIDATES = ['nvim', 'notepad'] as const

export function resolveEditorCommand(options?: ResolveEditorOptions): string {
  const env = options?.env ?? process.env
  const platform = options?.platform ?? process.platform
  const configured = options?.configEditor?.trim()
  if (configured) return configured

  const fromEnv = env.VISUAL?.trim() || env.EDITOR?.trim()
  if (fromEnv) return fromEnv

  const candidates = platform === 'win32' ? WIN32_EDITOR_CANDIDATES : POSIX_EDITOR_CANDIDATES
  for (const candidate of candidates) {
    if (isCommandOnPath(candidate, env, platform)) return candidate
  }
  return platform === 'win32' ? 'notepad' : 'vi'
}

export function splitCommandArgs(commandLine: string): { cmd: string; args: string[] } {
  const parts = commandLine.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []
  const cleaned = parts.map((p) => {
    if ((p.startsWith('"') && p.endsWith('"')) || (p.startsWith("'") && p.endsWith("'"))) {
      return p.slice(1, -1)
    }
    return p
  })
  return {
    cmd: cleaned[0] || resolveEditorCommand(),
    args: cleaned.slice(1)
  }
}

export async function runExternalEditorOnFile(
  filePath: string,
  options?: { editorCmd?: string; configEditor?: string }
): Promise<ExternalEditorResult> {
  const before = await fs.readFile(filePath, 'utf8')
  const editorLine =
    options?.editorCmd?.trim() || resolveEditorCommand({ configEditor: options?.configEditor })
  const { cmd, args } = splitCommandArgs(editorLine)

  const result = spawnSync(cmd, [...args, filePath], {
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })

  if (result.error) {
    const code = (result.error as { code?: string }).code
    const detail =
      code === 'ENOENT'
        ? `Editor "${cmd}" not found (from "${editorLine}"). Install it, set $EDITOR, or run \`writr config set editor <cmd>\`.`
        : `Failed to launch editor "${editorLine}": ${result.error.message}`
    return {
      saved: false,
      exitCode: result.status,
      content: before,
      unchanged: true,
      error: detail
    }
  }

  const after = await fs.readFile(filePath, 'utf8')
  const unchanged = after === before
  return {
    saved: (result.status ?? 1) === 0 && !unchanged,
    exitCode: result.status,
    content: after,
    unchanged
  }
}
