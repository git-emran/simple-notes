import type { AnyCommand } from './context.js'

interface Node {
  /** Every spelling of each path segment (name + aliases). */
  path: string[][]
  words: string[]
  descriptions: Map<string, string>
}

function collect(cmd: AnyCommand, trail: string[][] = [], out: Node[] = []): Node[] {
  const subs = cmd.commands as AnyCommand[]
  const words: string[] = []
  const descriptions = new Map<string, string>()
  for (const sub of subs) {
    for (const n of [sub.name(), ...sub.aliases()]) {
      words.push(n)
      descriptions.set(n, sub.description())
    }
  }
  for (const opt of cmd.options) {
    for (const f of [opt.short, opt.long]) if (f) words.push(f)
  }
  out.push({ path: trail, words, descriptions })
  for (const sub of subs) collect(sub, [...trail, [sub.name(), ...sub.aliases()]], out)
  return out
}

const combos = (path: string[][]): string[] =>
  path.reduce<string[]>((acc, names) => acc.flatMap((p) => names.map((n) => (p ? `${p} ${n}` : n))), [''])

export function generateCompletion(shell: string, program: AnyCommand): string {
  const nodes = collect(program)
  const bin = 'writr'
  if (shell === 'bash' || shell === 'zsh') {
    const cases = nodes
      .map((n) => `    ${combos(n.path).map((c) => `"${c}"`).join('|')}) opts="${n.words.join(' ')}" ;;`)
      .join('\n')
    const body = `_writr_complete() {
  local cur="\${COMP_WORDS[COMP_CWORD]}" path="" i opts=""
  for ((i=1; i<COMP_CWORD; i++)); do
    case "\${COMP_WORDS[i]}" in -*) ;; *) path+="\${COMP_WORDS[i]} " ;; esac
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
    for (const n of nodes) {
      const condition =
        n.path.length === 0
          ? '__fish_use_subcommand'
          : `__fish_seen_subcommand_from ${n.path[n.path.length - 1].join(' ')}`
      for (const w of n.words) {
        if (w.startsWith('--')) lines.push(`complete -c ${bin} -n '${condition}' -l ${w.slice(2)}`)
        else if (w.startsWith('-')) lines.push(`complete -c ${bin} -n '${condition}' -s ${w.slice(1)}`)
        else lines.push(`complete -c ${bin} -n '${condition}' -a '${w}' -d '${(n.descriptions.get(w) ?? '').replace(/'/g, '')}'`)
      }
    }
    return `${lines.join('\n')}\n`
  }
  if (shell === 'powershell') {
    const entries = nodes.flatMap((n) => combos(n.path).map((c) => `    '${c}' = @(${n.words.map((w) => `'${w}'`).join(', ')})`))
    return `Register-ArgumentCompleter -Native -CommandName ${bin} -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $map = @{
${entries.join('\n')}
  }
  $tokens = $commandAst.CommandElements | Select-Object -Skip 1 | ForEach-Object { $_.ToString() }
  $path = @($tokens | Where-Object { $_ -notlike '-*' -and $_ -ne $wordToComplete }) -join ' '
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
