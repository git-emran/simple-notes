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
import { shouldUseColor } from './theme.js'

export const CLI_VERSION = WRITR_VERSION

const HELP_CODES = new Set(['commander.helpDisplayed', 'commander.help', 'commander.version'])
const TOP_LEVEL_VALUE_FLAGS = new Set(['-V', '--vault'])

function sliceBeforeDashDash(argv: string[]): string[] {
  const idx = argv.indexOf('--')
  return idx >= 0 ? argv.slice(0, idx) : argv
}

function parseTopLevel(argv: string[]): {
  wantsJson: boolean
  noColor: boolean
  wantsVersion: boolean
  wantsHelp: boolean
  hasPositional: boolean
  hasUnknownFlag: boolean
  vault?: string
} {
  const head = sliceBeforeDashDash(argv)
  let wantsJson = false
  let noColor = false
  let wantsVersion = false
  let wantsHelp = false
  let hasPositional = false
  let hasUnknownFlag = false
  let vault: string | undefined

  for (let i = 0; i < head.length; i++) {
    const arg = head[i]
    if (arg === '-j' || arg === '--json') {
      wantsJson = true
      continue
    }
    if (arg === '--no-color') {
      noColor = true
      continue
    }
    if (arg === '--yes') {
      continue
    }
    if (arg === '-v' || arg === '--version') {
      if (!hasPositional) wantsVersion = true
      continue
    }
    if (arg === '-h' || arg === '--help') {
      wantsHelp = true
      continue
    }
    if (TOP_LEVEL_VALUE_FLAGS.has(arg)) {
      if (i + 1 < head.length) {
        vault = head[++i]
      } else {
        hasUnknownFlag = true
      }
      continue
    }
    if (arg.startsWith('--vault=')) {
      vault = arg.slice('--vault='.length)
      continue
    }
    if (arg.startsWith('-')) {
      if (!hasPositional) hasUnknownFlag = true
      continue
    }
    hasPositional = true
  }

  return { wantsJson, noColor, wantsVersion, wantsHelp, hasPositional, hasUnknownFlag, vault }
}

function formatRootFooter(env: CliEnv): string {
  const t = env.theme
  return [
    '',
    t.heading('Examples:'),
    `  ${t.cyan('writr')}                                     Launch interactive TUI (in a TTY)`,
    `  ${t.cyan('writr notes create')} ${t.yellow('"Meeting Notes"')}        Create a new note (reads piped stdin)`,
    `  ${t.cyan('writr notes search')} ${t.yellow('"roadmap"')} --status active`,
    `  ${t.cyan('writr tasks create')} ${t.yellow('"Ship v4"')} -p high      Add a high-priority Kanban task`,
    `  ${t.cyan('writr ai run')} ${t.yellow('"summarize"')} --note draft.md  Stream AI output over a note`,
    `  ${t.cyan('writr completion')} ${t.yellow('zsh')}                      Generate shell completions`,
    '',
    t.heading('Environment:'),
    `  ${t.cyan('WRITR_VAULT')}         Override active vault path (below --vault)`,
    `  ${t.cyan('WRITR_CONFIG_DIR')}    Override config directory`,
    `  ${t.cyan('OPENROUTER_API_KEY')}  API key for \`writr ai\` (overrides config)`,
    `  ${t.cyan('NO_COLOR')}            Disable colored output`,
    '',
    t.dim('Run "writr <command> --help" for command options. Exit codes: 0 ok, 1 error, 2 usage, 3 not found, 4 conflict, 5 path outside vault.')
  ].join('\n')
}

export function buildProgram(env: CliEnv, onTui: (vault?: string) => Promise<number>): Command {
  const { io, theme } = env
  const program = new Command()
    .name('writr')
    .description('Terminal CLI & TUI for Writer (Simple Notes)')
    .version(CLI_VERSION, '-v, --version', 'print the version')
    .helpOption('-h, --help', 'show help')
    .option('-V, --vault <path>', 'override the active vault path')
    .option('-j, --json', 'machine-readable JSON output')
    .option('--yes', 'assume "yes" for confirmation prompts')
    .option('--no-color', 'disable colored output')
    .showSuggestionAfterError(true)
    .showHelpAfterError(theme.dim('(run "writr --help" for usage)'))
    .exitOverride()
    .configureHelp({
      showGlobalOptions: false,
      styleTitle: (title) => theme.heading(title),
      styleCommandText: (str) => theme.bold(theme.cyan(str)),
      styleSubcommandText: (str) => theme.cyan(str),
      styleOptionText: (str) => theme.cyan(str),
      styleArgumentText: (str) => theme.yellow(str),
      styleDescriptionText: (str) => (theme.enabled ? str : str),
      styleUsage: (str) => (theme.enabled ? theme.dim(str) : str)
    })
    .configureOutput({
      writeOut: (text) => io.stdout(text),
      writeErr: (text) => io.stderr(text.replace(/\n$/, '')),
      outputError: (text, write) => write(text)
    })

  program.addHelpText('after', () => formatRootFooter(env))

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

function cleanCommanderMessage(message: string): string {
  return message
    .replace(/^error:\s*/i, '')
    .replace(/\n?\(run "writr --help" for usage\)\s*$/i, '')
    .trim()
}

export async function runCli(argv: string[], runtime: CliRuntimeOptions = {}): Promise<number> {
  const pre = parseTopLevel(argv)
  const env = makeEnv(runtime, pre.noColor)
  const { io, theme } = env

  const stdinIsTty = runtime.isStdinTTY ?? Boolean(process.stdin.isTTY)
  const stdoutIsTty = runtime.isStdoutTTY ?? runtime.io?.isTTY ?? Boolean(process.stdout.isTTY)
  const interactive = stdinIsTty && stdoutIsTty

  const launchTui = async (vault?: string): Promise<number> => {
    if (!runtime.launchTui) {
      io.stderr(theme.err('The interactive TUI is not available in this build.'))
      return EXIT_CODES.USAGE_OR_VALIDATION
    }
    if (!interactive) {
      io.stderr(theme.err('TUI mode requires an interactive terminal (TTY). Run `writr --help` for CLI commands.'))
      return EXIT_CODES.USAGE_OR_VALIDATION
    }
    return runtime.launchTui({ configDir: runtime.configDir, vaultOverride: vault ?? runtime.vaultOverride })
  }

  const program = buildProgram(env, launchTui)

  if (pre.wantsJson) {
    program.showHelpAfterError('')
    program.configureOutput({
      writeOut: (text) => io.stdout(text),
      writeErr: () => {},
      outputError: () => {}
    })
  } else if (theme.enabled) {
    const stderrColor = shouldUseColor(Boolean(process.stderr.isTTY), pre.noColor) || theme.enabled
    program.configureOutput({
      writeOut: (text) => io.stdout(text),
      writeErr: (text) => io.stderr(text.replace(/\n$/, '')),
      outputError: (text, write) => {
        if (!stderrColor) return write(text)
        const lines = text.replace(/\n$/, '').split('\n')
        const first = lines[0].replace(/^error:\s*/i, '')
        const rest = lines.slice(1)
        write([theme.err(first), ...rest].join('\n'))
      }
    })
  }

  if (pre.wantsVersion && !pre.hasUnknownFlag) {
    io.stdout(pre.wantsJson ? formatJson({ version: CLI_VERSION }) : CLI_VERSION)
    return EXIT_CODES.OK
  }

  // `writr` with no subcommand or unknown flags: TUI in a terminal, help otherwise.
  if (!pre.hasPositional && !pre.hasUnknownFlag && !pre.wantsHelp && !pre.wantsVersion) {
    if (runtime.launchTui && interactive) {
      return launchTui(pre.vault ?? runtime.vaultOverride)
    }
    const helpText = program.helpInformation().trimEnd()
    io.stdout(pre.wantsJson ? formatJson({ help: helpText }) : helpText)
    return EXIT_CODES.OK
  }

  try {
    await program.parseAsync(argv, { from: 'user' })
    return EXIT_CODES.OK
  } catch (error) {
    if (error instanceof CommanderError) {
      if (HELP_CODES.has(error.code)) return EXIT_CODES.OK
      if (error.code === 'writr.tuiExit') return error.exitCode
      if (pre.wantsJson) {
        const msg = cleanCommanderMessage(error.message) || 'Invalid command usage'
        io.stderr(formatJson({ error: msg, code: EXIT_CODES.USAGE_OR_VALIDATION }))
      }
      return EXIT_CODES.USAGE_OR_VALIDATION
    }
    const msg = error instanceof Error ? error.message : String(error)
    const exitCode = mapErrorToExitCode(error)
    if (pre.wantsJson) {
      io.stderr(formatJson({ error: msg, code: exitCode }))
    } else {
      io.stderr(theme.err(msg))
    }
    return exitCode
  }
}
