import { Argument, type Command } from '@commander-js/extra-typings'
import { emit, type CliEnv, globalsOf } from '../context.js'
import { assertConfigKey, CONFIG_KEYS, configFilePath, maskSecret, readConfig, writeConfig } from '../config-store.js'
import { formatJson, formatTable } from '../formatters.js'

export function registerConfig(program: Command, env: CliEnv): void {
  const { io, runtime, theme } = env
  const config = program.command('config').description('Read and write CLI settings (AI key, default model, and external editor)')
  const show = (key: string, value: string | undefined, reveal: boolean): string | null =>
    value === undefined ? null : key === 'ai.key' && !reveal ? maskSecret(value) : value

  config
    .command('list')
    .description('Show all settings (secrets are masked)')
    .option('--reveal', 'print secrets in full')
    .action(async (opts, cmd) => {
      const g = globalsOf(cmd)
      const file = configFilePath(runtime)
      const stored = await readConfig(runtime)
      const rows = CONFIG_KEYS.map((key) => ({ key, value: show(key, stored[key], opts.reveal === true) }))
      if (g.json) return io.stdout(formatJson({ file, settings: rows }))
      const table = formatTable(
        ['KEY', 'VALUE'],
        rows.map((r) => [theme.cyan(r.key), r.value ?? theme.dim('-')]),
        { theme }
      )
      io.stdout(theme.enabled ? `${table}\n${theme.dim(`file: ${file}`)}` : table)
    })

  config
    .command('get')
    .description('Print one setting')
    .addArgument(new Argument('<key>', 'config key').choices([...CONFIG_KEYS]))
    .option('--reveal', 'print secrets in full')
    .action(async (rawKey, opts, cmd) => {
      const key = assertConfigKey(rawKey)
      const value = show(key, (await readConfig(runtime))[key], opts.reveal === true)
      emit(env, globalsOf(cmd), { key, value }, value ?? '')
    })

  config
    .command('set')
    .description('Store a setting (use "writr config unset" to remove it)')
    .addArgument(new Argument('<key>', 'config key').choices([...CONFIG_KEYS]))
    .argument('<value>')
    .action(async (rawKey, value, _o, cmd) => {
      const key = assertConfigKey(rawKey)
      const stored = await readConfig(runtime)
      await writeConfig(runtime, { ...stored, [key]: value })
      emit(
        env,
        globalsOf(cmd),
        { key, saved: true, file: configFilePath(runtime) },
        theme.ok(`Saved ${theme.cyan(key)} to ${theme.dim(configFilePath(runtime))}`)
      )
    })

  config
    .command('unset')
    .description('Remove a setting')
    .addArgument(new Argument('<key>', 'config key').choices([...CONFIG_KEYS]))
    .action(async (rawKey, _o, cmd) => {
      const key = assertConfigKey(rawKey)
      const rest = { ...(await readConfig(runtime)) }
      delete rest[key]
      await writeConfig(runtime, rest)
      emit(env, globalsOf(cmd), { key, removed: true }, theme.ok(`Removed ${theme.cyan(key)}`))
    })
}
