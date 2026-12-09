import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'

export interface ExternalEditorResult {
  saved: boolean
  exitCode: number | null
  content: string
  unchanged: boolean
  error?: string
}

export function resolveEditorCommand(): string {
  return (
    process.env.VISUAL?.trim() ||
    process.env.EDITOR?.trim() ||
    (process.platform === 'win32' ? 'notepad' : 'vi')
  )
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
    cmd: cleaned[0] || 'vi',
    args: cleaned.slice(1)
  }
}

export async function runExternalEditorOnFile(
  filePath: string,
  options?: { editorCmd?: string }
): Promise<ExternalEditorResult> {
  const before = await fs.readFile(filePath, 'utf8')
  const editorLine = options?.editorCmd?.trim() || resolveEditorCommand()
  const { cmd, args } = splitCommandArgs(editorLine)

  const result = spawnSync(cmd, [...args, filePath], {
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })

  if (result.error) {
    return {
      saved: false,
      exitCode: result.status,
      content: before,
      unchanged: true,
      error: `Failed to launch editor "${editorLine}": ${result.error.message}`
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
