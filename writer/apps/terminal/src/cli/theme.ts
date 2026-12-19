// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g

export interface Theme {
  enabled: boolean
  bold: (s: string) => string
  dim: (s: string) => string
  italic: (s: string) => string
  underline: (s: string) => string
  cyan: (s: string) => string
  blue: (s: string) => string
  green: (s: string) => string
  yellow: (s: string) => string
  red: (s: string) => string
  magenta: (s: string) => string
  gray: (s: string) => string
  ok: (s: string) => string
  warn: (s: string) => string
  err: (s: string) => string
  heading: (s: string) => string
  path: (s: string) => string
  id: (s: string) => string
  tag: (s: string) => string
  status: (value: string | null | undefined) => string
  priority: (value: string | null | undefined) => string
  rule: (width?: number) => string
  highlightMatch: (text: string, query?: string) => string
  renderMarkdown: (content: string) => string
}

export function shouldUseColor(isTTY: boolean, noColorFlag = false): boolean {
  if (noColorFlag) return false
  const force = process.env.FORCE_COLOR
  if (force !== undefined && force !== '') {
    return force !== '0' && force.toLowerCase() !== 'false'
  }
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return false
  if (process.env.TERM === 'dumb') return false
  return isTTY
}

export function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, '')
}

export function visibleLength(text: string): number {
  return stripAnsi(text).length
}

function wrap(enabled: boolean, open: string, close: string): (s: string) => string {
  if (!enabled) return (s) => s
  return (s) => (s === '' ? '' : `${open}${s}${close}`)
}

export function createTheme(enabled: boolean): Theme {
  const bold = wrap(enabled, '\x1b[1m', '\x1b[22m')
  const dim = wrap(enabled, '\x1b[2m', '\x1b[22m')
  const italic = wrap(enabled, '\x1b[3m', '\x1b[23m')
  const underline = wrap(enabled, '\x1b[4m', '\x1b[24m')
  const cyan = wrap(enabled, '\x1b[36m', '\x1b[39m')
  const blue = wrap(enabled, '\x1b[34m', '\x1b[39m')
  const green = wrap(enabled, '\x1b[32m', '\x1b[39m')
  const yellow = wrap(enabled, '\x1b[33m', '\x1b[39m')
  const red = wrap(enabled, '\x1b[31m', '\x1b[39m')
  const magenta = wrap(enabled, '\x1b[35m', '\x1b[39m')
  const gray = wrap(enabled, '\x1b[90m', '\x1b[39m')
  const bgMatch = wrap(enabled, '\x1b[43;30m', '\x1b[49;39m')

  const status = (value: string | null | undefined): string => {
    if (!value) return dim('-')
    const normalized = value.toLowerCase()
    if (!enabled) return value
    if (normalized === 'active') return green(value)
    if (normalized === 'on hold') return yellow(value)
    if (normalized === 'completed') return cyan(value)
    if (normalized === 'dropped') return gray(value)
    return value
  }

  const priority = (value: string | null | undefined): string => {
    const label = value ?? 'low'
    if (!enabled) return label
    if (label === 'high') return bold(red(label))
    if (label === 'medium') return yellow(label)
    return dim(label)
  }

  const renderMarkdownLine = (line: string, inFence: boolean): string => {
    if (!enabled) return line
    if (/^\s*```/.test(line)) return magenta(line)
    if (inFence) return cyan(line)
    if (/^#{1,6}\s+/.test(line)) return bold(cyan(line))
    if (/^\s*[-*]\s+\[(x|X)\]\s+/.test(line)) return green(line)
    if (/^\s*[-*]\s+\[\s\]\s+/.test(line)) return yellow(line)
    if (/^\s*>\s?/.test(line)) return italic(gray(line))
    if (/^\s*([-*_]){3,}\s*$/.test(line)) return dim('─'.repeat(Math.min(line.length, 48)))
    // Inline code and bold spans
    let out = line.replace(/`([^`]+)`/g, (_m, code: string) => cyan(`\`${code}\``))
    out = out.replace(/\*\*([^*]+)\*\*/g, (_m, text: string) => bold(text))
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) => `${underline(blue(label))} ${dim(`(${url})`)}`)
    if (/^\s*[-*+]\s+/.test(out)) {
      out = out.replace(/^(\s*)([-*+])(\s+)/, (_m, indent: string, _bullet: string, sp: string) => `${indent}${cyan('•')}${sp}`)
    }
    return out
  }

  const renderMarkdown = (content: string): string => {
    if (!enabled) return content
    let inFence = false
    return content
      .split('\n')
      .map((line) => {
        const isFence = /^\s*```/.test(line)
        const rendered = renderMarkdownLine(line, inFence)
        if (isFence) inFence = !inFence
        return rendered
      })
      .join('\n')
  }

  const highlightMatch = (text: string, query?: string): string => {
    if (!enabled || !query) return text
    const needle = query.trim()
    if (!needle) return text
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return text.replace(new RegExp(escaped, 'gi'), (m) => bgMatch(m))
  }

  return {
    enabled,
    bold,
    dim,
    italic,
    underline,
    cyan,
    blue,
    green,
    yellow,
    red,
    magenta,
    gray,
    ok: (s) => (enabled ? `${green('✓')} ${s}` : s),
    warn: (s) => (enabled ? `${yellow('!')} ${s}` : s),
    err: (s) => (enabled ? `${red('✗')} ${bold(red('Error:'))} ${s}` : `Error: ${s}`),
    heading: (s) => bold(cyan(s)),
    path: (s) => cyan(s),
    id: (s) => dim(s),
    tag: (s) => (s ? magenta(`#${s}`) : dim('-')),
    status,
    priority,
    rule: (width = 48) => (enabled ? dim('─'.repeat(width)) : '-'.repeat(width)),
    highlightMatch,
    renderMarkdown
  }
}

export interface Spinner {
  update: (label: string) => void
  stop: () => void
}

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

export function createSpinner(
  initialLabel: string,
  options: { enabled: boolean; stream?: { write: (text: string) => unknown } }
): Spinner {
  if (!options.enabled) {
    return { update: () => {}, stop: () => {} }
  }
  const stream = options.stream ?? process.stderr
  let label = initialLabel
  let frame = 0
  let stopped = false

  const draw = () => {
    if (stopped) return
    const glyph = `\x1b[36m${SPINNER_FRAMES[frame % SPINNER_FRAMES.length]}\x1b[39m`
    stream.write(`\r\x1b[2K${glyph} \x1b[2m${label}\x1b[22m`)
    frame++
  }

  draw()
  const timer = setInterval(draw, 80)
  timer.unref?.()

  return {
    update: (next) => {
      label = next
    },
    stop: () => {
      if (stopped) return
      stopped = true
      clearInterval(timer)
      stream.write('\r\x1b[2K')
    }
  }
}
