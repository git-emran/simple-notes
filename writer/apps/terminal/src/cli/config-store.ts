import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveAppConfigDir, ValidationError } from '@writr/core'
import type { CliRuntimeOptions } from './context.js'

export const CONFIG_KEYS = ['ai.key', 'ai.model', 'editor'] as const
export type ConfigKey = (typeof CONFIG_KEYS)[number]
export type CliConfig = Partial<Record<ConfigKey, string>>

export const configFilePath = (runtime: CliRuntimeOptions): string =>
  path.join(resolveAppConfigDir(runtime.configDir), 'writr-cli.json')

export async function readConfig(runtime: CliRuntimeOptions): Promise<CliConfig> {
  try {
    const raw = JSON.parse(await fs.readFile(configFilePath(runtime), 'utf8')) as CliConfig
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

export async function writeConfig(runtime: CliRuntimeOptions, config: CliConfig): Promise<void> {
  const file = configFilePath(runtime)
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  // 0600: the file may contain an API key (POSIX only; Windows ignores the mode bits).
  await fs.writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
  await fs.rename(tmp, file)
}

export function assertConfigKey(key: string): ConfigKey {
  if (!(CONFIG_KEYS as readonly string[]).includes(key)) {
    throw new ValidationError(`Unknown config key "${key}". Valid keys: ${CONFIG_KEYS.join(', ')}`)
  }
  return key as ConfigKey
}

export const maskSecret = (value: string): string =>
  value.length <= 8 ? '****' : `${value.slice(0, 3)}...${value.slice(-4)}`

/** API key precedence: OPENROUTER_API_KEY env var, then `writr config set ai.key`. */
export async function resolveAiKey(runtime: CliRuntimeOptions): Promise<string | undefined> {
  return process.env.OPENROUTER_API_KEY?.trim() || (await readConfig(runtime))['ai.key']?.trim() || undefined
}
