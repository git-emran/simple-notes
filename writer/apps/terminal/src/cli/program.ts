import { Command, CommanderError } from '@commander-js/extra-typings'
import { WRITR_VERSION } from '../version.js'
import { registerAi } from './commands/ai.js'
import { registerBoards } from './commands/boards.js'
import { registerCompletion } from './commands/completion.js'
import { registerConfig } from './commands/config.js'
import { registerNotes } from './commands/notes.js'
import { registerTasks } from './commands/tasks.js'
import { registerWorkspace } from './commands/workspace.js'
import { makeEnv, type CliEnv, type CliRuntimeOptions } from './context.js'
import { EXIT_CODES, mapErrorToExitCode } from './errors.js'
import { formatJson } from './formatters.js'

export const CLI_VERSION = WRITR_VERSION

const HELP_CODES = new Set(['commander.helpDisplayed', 'commander.help', 'commander.version'])

export function buildProgram(env: CliEnv, onTui: (vault?: string) => Promise<number>): Command {
  const { io } = env
  const program = new Command()
    .name('writr')
    .description('Terminal CLI & TUI for Writer (Simple Notes)')
    .version(CLI_VERSION, '-v, --version', 'print the version')
    .helpOption('-h, --help', 'show help')
    .option('-V, --vault <path>', 'override the active vault path')
    .option('-j, --json', 'machine-readable JSON output')
    .option('--yes', 'assume "yes" for confirmation prompts')
    .showHelpAfterError('(run "writr --help" for usage)')
    .exitOverride()
    .configureOutput({
      writeOut: (text) => io.stdout(text),
      writeErr: (text) => io.stderr(text.replace(/\n$/, '')),
      outputError: (text, write) => write(text)
    })

  registerNotes(program, env)
  registerBoards(program, env)
  registerTasks(program, env)
  registerWorkspace(program, env)
  registerAi(program, env)
  registerConfig(program, env)
  registerCompletion(program, env)

  program
    .command('tui')
    .description('Launch the interactive full-screen terminal UI')
    .action(async (_o, cmd) => {
      const code = await onTui(cmd.optsWithGlobals().vault)
      if (code !== EXIT_CODES.OK) throw new CommanderError(code, 'writr.tuiExit', '')
    })

  return program
}

export async function runCli(argv: string[], runtime: CliRuntimeOptions = {}): Promise<number> {
  const env = makeEnv(runtime)
  const { io } = env

  const stdinIsTty = runtime.isStdinTTY ?? Boolean(process.stdin.isTTY)
  const stdoutIsTty = runtime.isStdoutTTY ?? runtime.io?.isTTY ?? Boolean(process.stdout.isTTY)
  const interactive = stdinIsTty && stdoutIsTty

  const launchTui = async (vault?: string): Promise<number> => {
    if (!runtime.launchTui) {
      io.stderr('The interactive TUI is not available in this build.')
      return EXIT_CODES.USAGE_OR_VALIDATION
    }
    if (!interactive) {
      io.stderr('TUI mode requires an interactive terminal (TTY). Run `writr --help` for CLI commands.')
      return EXIT_CODES.USAGE_OR_VALIDATION
    }
    return runtime.launchTui({ configDir: runtime.configDir, vaultOverride: vault ?? runtime.vaultOverride })
  }

  const program = buildProgram(env, launchTui)
  const wantsJson = argv.includes('--json') || argv.includes('-j')

  if (argv.includes('--version') || argv.includes('-v')) {
    io.stdout(wantsJson ? formatJson({ version: CLI_VERSION }) : CLI_VERSION)
    return EXIT_CODES.OK
  }

  // `writr` with no arguments: TUI in a terminal, help otherwise.
  if (argv.filter((a) => !a.startsWith('-')).length === 0 && !argv.some((a) => ['-h', '--help', '-v', '--version'].includes(a))) {
    if (runtime.launchTui && interactive) {
      const vaultIdx = argv.findIndex((a) => a === '-V' || a === '--vault')
      return launchTui(vaultIdx >= 0 ? argv[vaultIdx + 1] : runtime.vaultOverride)
    }
    io.stdout(wantsJson ? formatJson({ help: program.helpInformation() }) : program.helpInformation().trimEnd())
    return EXIT_CODES.OK
  }

  try {
    await program.parseAsync(argv, { from: 'user' })
    return EXIT_CODES.OK
  } catch (error) {
    if (error instanceof CommanderError) {
      if (HELP_CODES.has(error.code)) return EXIT_CODES.OK
      if (error.code === 'writr.tuiExit') return error.exitCode
      return EXIT_CODES.USAGE_OR_VALIDATION
    }
    const msg = error instanceof Error ? error.message : String(error)
    if (wantsJson) {
      io.stderr(formatJson({ error: msg, code: error instanceof Error ? error.name : 'Error' }))
    } else {
      io.stderr(`Error: ${msg}`)
    }
    return mapErrorToExitCode(error)
  }
}
