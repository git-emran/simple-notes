import type { Command } from '@commander-js/extra-typings'
import { emit, type CliEnv, globalsOf } from '../context.js'
import { assertConfigKey, CONFIG_KEYS, configFilePath, maskSecret, readConfig, writeConfig } from '../config-store.js'
import { formatJson, formatTable } from '../formatters.js'

export function registerConfig(program: Command, env: CliEnv): void {
  const { io, runtime } = env
  const config = program.command('config').description('Read and write CLI settings (AI key, default model, and external editor)')
  const show = (key: string, value: string | undefined, reveal: boolean): string | null =>
    value === undefined ? null : key === 'ai.key' && !reveal ? maskSecret(value) : value

  config
    .command('list')
    .description('Show all settings (secrets are masked)')
    .option('--reveal', 'print secrets in full')
    .action(async (opts, cmd) => {
      const g = globalsOf(cmd)
      const stored = await readConfig(runtime)
      const rows = CONFIG_KEYS.map((key) => ({ key, value: show(key, stored[key], opts.reveal === true) }))
      if (g.json) return io.stdout(formatJson({ file: configFilePath(runtime), settings: rows }))
      io.stdout(formatTable(['KEY', 'VALUE'], rows.map((r) => [r.key, r.value ?? '-'])))
    })

  config
    .command('get')
    .description('Print one setting')
    .argument('<key>', CONFIG_KEYS.join(' | '))
    .option('--reveal', 'print secrets in full')
    .action(async (rawKey, opts, cmd) => {
      const key = assertConfigKey(rawKey)
      const value = show(key, (await readConfig(runtime))[key], opts.reveal === true)
      emit(env, globalsOf(cmd), { key, value }, value ?? '')
    })

  config
    .command('set')
    .description('Store a setting (use "writr config unset" to remove it)')
    .argument('<key>', CONFIG_KEYS.join(' | '))
    .argument('<value>')
    .action(async (rawKey, value, _o, cmd) => {
      const key = assertConfigKey(rawKey)
      const stored = await readConfig(runtime)
      await writeConfig(runtime, { ...stored, [key]: value })
      emit(env, globalsOf(cmd), { key, saved: true, file: configFilePath(runtime) }, `Saved ${key} to ${configFilePath(runtime)}`)
    })

  config
    .command('unset')
    .description('Remove a setting')
    .argument('<key>')
    .action(async (rawKey, _o, cmd) => {
      const key = assertConfigKey(rawKey)
      const rest = { ...(await readConfig(runtime)) }
      delete rest[key]
      await writeConfig(runtime, rest)
      emit(env, globalsOf(cmd), { key, removed: true }, `Removed ${key}`)
    })
}
