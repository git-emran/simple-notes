import { shouldUseColor, visibleLength, type Theme } from './theme.js'

export interface OutputWriter {
  stdout: (text: string) => void
  stderr: (text: string) => void
  isTTY: boolean
  /** Raw, unbuffered stdout write (no added newline); used for streaming output such as `ai run`. */
  write?: (text: string) => void
}

export const defaultOutputWriter = (noColorFlag = false): OutputWriter => {
  const isTTY = shouldUseColor(Boolean(process.stdout.isTTY), noColorFlag)
  return {
    stdout: (text: string) => {
      process.stdout.write(text.endsWith('\n') ? text : `${text}\n`)
    },
    stderr: (text: string) => {
      process.stderr.write(text.endsWith('\n') ? text : `${text}\n`)
    },
    isTTY,
    write: (text: string) => {
      process.stdout.write(text)
    }
  }
}

export function formatJson(data: unknown): string {
  return JSON.stringify(data, null, 2)
}

export interface TableOptions {
  theme?: Theme
  align?: Array<'left' | 'right'>
}

function padVisible(text: string, width: number, align: 'left' | 'right' = 'left'): string {
  const len = visibleLength(text)
  const pad = Math.max(0, width - len)
  if (pad === 0) return text
  return align === 'right' ? `${' '.repeat(pad)}${text}` : `${text}${' '.repeat(pad)}`
}

export function formatTable(headers: string[], rows: string[][], options: TableOptions = {}): string {
  if (rows.length === 0) return ''
  const { theme, align = [] } = options
  const styled = Boolean(theme?.enabled)

  const widths = headers.map((h, i) =>
    Math.max(visibleLength(h), ...rows.map((r) => visibleLength(r[i] ?? '')))
  )

  const ruleChar = styled ? '─' : '-'
  const sepRaw = widths.map((w) => ruleChar.repeat(w)).join('  ')
  const sep = styled ? theme!.dim(sepRaw) : sepRaw

  const headerLine = headers
    .map((h, i) => {
      const padded = padVisible(h, widths[i], align[i] ?? 'left')
      return styled ? theme!.bold(theme!.dim(padded)) : padded
    })
    .join('  ')
    .replace(/\s+$/, '')

  const bodyLines = rows.map((cols) =>
    cols
      .map((c, i) => padVisible(c ?? '', widths[i], align[i] ?? 'left'))
      .join('  ')
      .replace(/\s+$/, '')
  )

  return [headerLine, sep, ...bodyLines].join('\n')
}

export function formatTimestamp(ms?: number, options: { relative?: boolean; now?: number } = {}): string {
  if (!ms) return '-'
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return '-'

  if (options.relative) {
    const now = options.now ?? Date.now()
    const diffSec = Math.floor((now - ms) / 1000)
    if (diffSec >= 0 && diffSec < 45) return 'just now'
    if (diffSec >= 45 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
    if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
    if (diffSec >= 86400 && diffSec < 86400 * 14) return `${Math.floor(diffSec / 86400)}d ago`
  }

  return date.toISOString().replace('T', ' ').slice(0, 16)
}
