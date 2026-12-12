import readline from 'node:readline'
import type { CliEnv, GlobalOptions } from './context.js'
import { ValidationError } from '@writr/core'

/** Asks for confirmation. `--yes` skips it; non-interactive runs must pass `--yes` explicitly. */
export async function confirmAction(env: CliEnv, g: GlobalOptions, message: string): Promise<void> {
  if (g.yes) return
  const interactive = env.runtime.isStdinTTY ?? Boolean(process.stdin.isTTY)
  if (!interactive) {
    throw new ValidationError(`${message} Refusing to continue without confirmation: re-run with --yes.`)
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr })
  const answer = await new Promise<string>((resolve) => rl.question(`${message} [y/N] `, resolve))
  rl.close()
  if (!/^y(es)?$/i.test(answer.trim())) throw new Error('Aborted.')
}
