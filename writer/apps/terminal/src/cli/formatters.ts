export interface OutputWriter {
  stdout: (text: string) => void
  stderr: (text: string) => void
  isTTY: boolean
  /** Raw, unbuffered stdout write (no added newline); used for streaming output such as `ai run`. */
  write?: (text: string) => void
}

export const defaultOutputWriter = (): OutputWriter => ({
  stdout: (text: string) => {
    process.stdout.write(text.endsWith('\n') ? text : `${text}\n`)
  },
  stderr: (text: string) => {
    process.stderr.write(text.endsWith('\n') ? text : `${text}\n`)
  },
  isTTY: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
  write: (text: string) => {
    process.stdout.write(text)
  }
})

export function formatJson(data: unknown): string {
  return JSON.stringify(data, null, 2)
}

export function formatTable(headers: string[], rows: string[][]): string {
  if (rows.length === 0) return ''
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length))
  )
  const sep = widths.map((w) => '-'.repeat(w)).join('  ')
  const formatRow = (cols: string[]) =>
    cols.map((c, i) => (c ?? '').padEnd(widths[i])).join('  ').trimEnd()

  return [formatRow(headers), sep, ...rows.map(formatRow)].join('\n')
}

export function formatTimestamp(ms?: number): string {
  if (!ms) return '-'
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toISOString().replace('T', ' ').slice(0, 16)
}
