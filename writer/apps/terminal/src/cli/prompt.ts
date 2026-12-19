import readline from 'node:readline'
import { ValidationError } from '@writr/core'
import type { CliEnv, GlobalOptions } from './context.js'
import { shouldUseColor } from './theme.js'

/** Asks for confirmation. `--yes` skips it; non-interactive runs must pass `--yes` explicitly. */
export async function confirmAction(env: CliEnv, g: GlobalOptions, message: string): Promise<void> {
  if (g.yes) return
  const interactive = env.runtime.isStdinTTY ?? Boolean(process.stdin.isTTY)
  if (!interactive) {
    throw new ValidationError(`${message} Refusing to continue without confirmation: re-run with --yes.`)
  }
  const color = env.theme.enabled && shouldUseColor(Boolean(process.stderr.isTTY), g.color === false)
  const promptText = color ? `\x1b[33m?\x1b[39m ${message} \x1b[2m[y/N]\x1b[22m ` : `${message} [y/N] `
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr })
  const answer = await new Promise<string>((resolve) => rl.question(promptText, resolve))
  rl.close()
  if (!/^y(es)?$/i.test(answer.trim())) throw new Error('Aborted.')
}
