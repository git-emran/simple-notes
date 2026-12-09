export interface ParsedArgs {
  positionals: string[]
  flags: Record<string, string | boolean>
}

export function parseArgv(argv: string[]): ParsedArgs {
  const positionals: string[] = []
  const flags: Record<string, string | boolean> = {}

  let i = 0
  let doubleDashSeen = false

  while (i < argv.length) {
    const token = argv[i]

    if (!doubleDashSeen && token === '--') {
      doubleDashSeen = true
      i += 1
      continue
    }

    if (!doubleDashSeen && token.startsWith('--')) {
      const eqIdx = token.indexOf('=')
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx)
        const val = token.slice(eqIdx + 1)
        flags[key] = val
        i += 1
        continue
      }

      const key = token.slice(2)
      const next = argv[i + 1]
      const booleanOnlyFlags = new Set([
        'json',
        'help',
        'version',
        'force',
        'complete',
        'incomplete',
        'stdin'
      ])
      if (!booleanOnlyFlags.has(key) && next !== undefined && !next.startsWith('-')) {
        flags[key] = next
        i += 2
      } else {
        flags[key] = true
        i += 1
      }
      continue
    }

    if (!doubleDashSeen && token.startsWith('-') && token.length > 1) {
      const short = token.slice(1)
      if (short === 'h') flags.help = true
      else if (short === 'v') flags.version = true
      else if (short === 'j') flags.json = true
      else if (short === 'V' || short === 'b' || short === 'c' || short === 'p' || short === 'd') {
        const keyMap: Record<string, string> = {
          V: 'vault',
          b: 'board',
          c: 'column',
          p: 'priority',
          d: 'description'
        }
        const mapped = keyMap[short]
        const next = argv[i + 1]
        if (next !== undefined && !next.startsWith('-')) {
          flags[mapped] = next
          i += 2
        } else {
          flags[mapped] = true
          i += 1
        }
      } else {
        flags[short] = true
        i += 1
      }
      continue
    }

    positionals.push(token)
    i += 1
  }

  return { positionals, flags }
}

export function getStringFlag(
  flags: Record<string, string | boolean>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = flags[key]
    if (typeof val === 'string') return val
  }
  return undefined
}

export function getBooleanFlag(
  flags: Record<string, string | boolean>,
  ...keys: string[]
): boolean {
  return keys.some((key) => flags[key] === true || flags[key] === 'true')
}
