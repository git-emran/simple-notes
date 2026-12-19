import type { AnyCommand } from './context.js'

interface OptionMeta {
  flags: string[]
  description: string
  takesValue: boolean
  choices?: string[]
}

interface Node {
  /** Every spelling of each path segment (name + aliases). */
  path: string[][]
  subcommands: Array<{ names: string[]; description: string }>
  options: OptionMeta[]
  words: string[]
  descriptions: Map<string, string>
  firstArgChoices?: string[]
}

interface ArgLike {
  argChoices?: readonly string[]
}

interface OptionLike {
  short?: string
  long?: string
  description?: string
  required?: boolean
  optional?: boolean
  argChoices?: readonly string[]
}

function collect(cmd: AnyCommand, trail: string[][] = [], out: Node[] = []): Node[] {
  const subs = cmd.commands as AnyCommand[]
  const subcommands: Node['subcommands'] = []
  const words: string[] = []
  const descriptions = new Map<string, string>()

  for (const sub of subs) {
    const names = [sub.name(), ...sub.aliases()]
    subcommands.push({ names, description: sub.description() })
    for (const n of names) {
      words.push(n)
      descriptions.set(n, sub.description())
    }
  }

  const options: OptionMeta[] = []
  for (const opt of cmd.options as unknown as OptionLike[]) {
    const flags = [opt.short, opt.long].filter((f): f is string => Boolean(f))
    if (flags.length === 0) continue
    options.push({
      flags,
      description: opt.description ?? '',
      takesValue: Boolean(opt.required || opt.optional),
      choices: opt.argChoices ? [...opt.argChoices] : undefined
    })
    for (const f of flags) {
      words.push(f)
      descriptions.set(f, opt.description ?? '')
    }
  }

  const args = (cmd as unknown as { registeredArguments?: ArgLike[] }).registeredArguments ?? []
  const firstArgChoices = args[0]?.argChoices ? [...args[0].argChoices] : undefined
  if (firstArgChoices) {
    for (const c of firstArgChoices) {
      if (!words.includes(c)) words.push(c)
    }
  }

  out.push({ path: trail, subcommands, options, words, descriptions, firstArgChoices })
  for (const sub of subs) collect(sub, [...trail, [sub.name(), ...sub.aliases()]], out)
  return out
}

const combos = (path: string[][]): string[] =>
  path.reduce<string[]>((acc, names) => acc.flatMap((p) => names.map((n) => (p ? `${p} ${n}` : n))), [''])

const escapeSingle = (s: string): string => s.replace(/'/g, '')
const escapeBashCase = (s: string): string => s.replace(/"/g, '\\"')

export function generateCompletion(shell: string, program: AnyCommand): string {
  const nodes = collect(program)
  const bin = 'writr'

  if (shell === 'bash' || shell === 'zsh') {
    const valueFlags = new Set<string>()
    const optChoiceCases: string[] = []
    for (const n of nodes) {
      for (const opt of n.options) {
        if (opt.takesValue) for (const f of opt.flags) valueFlags.add(f)
        if (opt.choices && opt.choices.length > 0) {
          optChoiceCases.push(`    ${opt.flags.join('|')}) opts="${opt.choices.join(' ')}" ;;`)
        }
      }
    }
    const uniqueOptChoiceCases = [...new Set(optChoiceCases)]
    const valueFlagPattern = [...valueFlags].sort().join('|')
    const cases = nodes
      .map(
        (n) =>
          `    ${combos(n.path)
            .map((c) => `"${escapeBashCase(c)}"`)
            .join('|')}) opts="${n.words.map(escapeBashCase).join(' ')}" ;;`
      )
      .join('\n')

    const optChoiceBlock =
      uniqueOptChoiceCases.length > 0
        ? `  case "$prev" in\n${uniqueOptChoiceCases.join('\n')}\n    *)\n      opts="" ;;\n  esac\n  if [[ -n "$opts" ]]; then\n    COMPREPLY=( $(compgen -W "$opts" -- "$cur") )\n    return 0\n  fi\n`
        : ''

    const body = `_writr_complete() {
  local cur="\${COMP_WORDS[COMP_CWORD]}"
  local prev="\${COMP_WORDS[COMP_CWORD-1]}"
  local path="" i skip=0 opts=""
${optChoiceBlock}  for ((i=1; i<COMP_CWORD; i++)); do
    if ((skip)); then skip=0; continue; fi
    case "\${COMP_WORDS[i]}" in
      ${valueFlagPattern || '--vault|-V'}) skip=1 ;;
      -*) ;;
      *) path+="\${COMP_WORDS[i]} " ;;
    esac
  done
  case "\${path% }" in
${cases}
  esac
  COMPREPLY=( $(compgen -W "$opts" -- "$cur") )
}
complete -F _writr_complete ${bin}
`
    return shell === 'zsh' ? `autoload -U +X bashcompinit && bashcompinit\n${body}` : body
  }

  if (shell === 'fish') {
    const lines: string[] = [`complete -c ${bin} -f`]
    const pathCondition = (trail: string[][]): string => {
      if (trail.length === 0) return '__fish_use_subcommand'
      if (trail.length === 1) {
        return `__fish_seen_subcommand_from ${trail[0].join(' ')}; and not __fish_seen_subcommand_from ${collectDirectChildren(nodes, trail).join(' ') || '__none__'}`
      }
      return trail.map((seg) => `__fish_seen_subcommand_from ${seg.join(' ')}`).join('; and ')
    }

    for (const n of nodes) {
      const cond = pathCondition(n.path)
      for (const sub of n.subcommands) {
        for (const name of sub.names) {
          lines.push(
            `complete -c ${bin} -n '${cond}' -a '${name}' -d '${escapeSingle(sub.description)}'`
          )
        }
      }
      for (const opt of n.options) {
        const parts = [`complete -c ${bin} -n '${cond}'`]
        for (const f of opt.flags) {
          if (f.startsWith('--')) parts.push(`-l ${f.slice(2)}`)
          else if (f.startsWith('-')) parts.push(`-s ${f.slice(1)}`)
        }
        if (opt.choices && opt.choices.length > 0) {
          parts.push(`-r -a '${opt.choices.join(' ')}'`)
        } else if (opt.takesValue) {
          parts.push('-r')
        }
        if (opt.description) parts.push(`-d '${escapeSingle(opt.description)}'`)
        lines.push(parts.join(' '))
      }
      if (n.firstArgChoices && n.firstArgChoices.length > 0) {
        lines.push(`complete -c ${bin} -n '${cond}' -a '${n.firstArgChoices.join(' ')}'`)
      }
    }
    return `${lines.join('\n')}\n`
  }

  if (shell === 'powershell') {
    const valueFlags = new Set<string>()
    const optChoiceEntries: string[] = []
    for (const n of nodes) {
      for (const opt of n.options) {
        if (opt.takesValue) for (const f of opt.flags) valueFlags.add(f)
        if (opt.choices && opt.choices.length > 0) {
          for (const f of opt.flags) {
            optChoiceEntries.push(`    '${f}' = @(${opt.choices.map((c) => `'${c}'`).join(', ')})`)
          }
        }
      }
    }
    const entries = nodes.flatMap((n) =>
      combos(n.path).map((c) => `    '${c}' = @(${n.words.map((w) => `'${w}'`).join(', ')})`)
    )
    const valFlagsList = [...valueFlags].sort().map((f) => `'${f}'`).join(', ')
    return `Register-ArgumentCompleter -Native -CommandName ${bin} -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $valueFlags = @(${valFlagsList})
  $optChoices = @{
${[...new Set(optChoiceEntries)].join('\n')}
  }
  $tokens = @($commandAst.CommandElements | Select-Object -Skip 1 | ForEach-Object { $_.ToString() })
  if ($tokens.Count -ge 1) {
    $prev = if ($wordToComplete -and $tokens.Count -ge 2) { $tokens[$tokens.Count - 2] } elseif (-not $wordToComplete) { $tokens[$tokens.Count - 1] } else { '' }
    if ($prev -and $optChoices.ContainsKey($prev)) {
      $optChoices[$prev] | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
        [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
      }
      return
    }
  }
  $map = @{
${entries.join('\n')}
  }
  $parts = @()
  $skip = $false
  foreach ($tok in $tokens) {
    if ($skip) { $skip = $false; continue }
    if ($tok -eq $wordToComplete) { continue }
    if ($valueFlags -contains $tok) { $skip = $true; continue }
    if ($tok -notlike '-*') { $parts += $tok }
  }
  $path = $parts -join ' '
  $candidates = $map[$path]
  if (-not $candidates) { $candidates = $map[''] }
  $candidates | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
  }
}
`
  }

  throw new Error(`Unsupported shell "${shell}". Use bash, zsh, fish or powershell.`)
}

function collectDirectChildren(nodes: Node[], trail: string[][]): string[] {
  const match = nodes.find(
    (n) =>
      n.path.length === trail.length &&
      n.path.every((seg, i) => seg[0] === trail[i][0])
  )
  return match ? match.subcommands.flatMap((s) => s.names) : []
}
