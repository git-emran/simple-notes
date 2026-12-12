import { Argument, type Command } from '@commander-js/extra-typings'
import { generateCompletion } from '../completion.js'
import type { CliEnv } from '../context.js'

export function registerCompletion(program: Command, env: CliEnv): void {
  program
    .command('completion')
    .description('Print a shell completion script (bash, zsh, fish, powershell)')
    .addArgument(new Argument('<shell>', 'target shell').choices(['bash', 'zsh', 'fish', 'powershell']))
    .action((shell) => {
      env.io.stdout(generateCompletion(shell, program).trimEnd())
    })
}
