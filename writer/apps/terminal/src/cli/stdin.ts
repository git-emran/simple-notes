import fs from 'node:fs'
import net from 'node:net'
import type { CliRuntimeOptions } from './context.js'

/** How long an *implicit* (not requested with --stdin / "-") read waits for the first byte. */
const IMPLICIT_FIRST_BYTE_TIMEOUT_MS = 2000

function stdinLooksLikePipeOrFile(): boolean {
  try {
    const stat = fs.fstatSync(0)
    if (stat.isFile() || stat.isFIFO() || stat.isSocket()) return true
  } catch {
    // fall through to the stream-type check
  }
  // Windows reports pipes as none of the above; libuv exposes them as net.Socket.
  return process.stdin instanceof net.Socket
}

/**
 * Reads piped (non-TTY) stdin.
 *  - `forceRead` (--stdin / "-"): waits for EOF however long the producer takes.
 *  - implicit: only when stdin looks like a pipe/file, and gives up if no byte arrives within a grace
 *    period, so an idle open pipe (CI, subshells) cannot hang the command.
 */
export async function readNonTtyStdin(forceRead = false): Promise<string | undefined> {
  if (process.stdin.isTTY) return undefined

  if (!forceRead && !stdinLooksLikePipeOrFile()) return undefined

  return new Promise<string | undefined>((resolve) => {
    const chunks: Buffer[] = []
    let hasData = false
    let settled = false

    const finish = (text?: string) => {
      if (settled) return
      settled = true
      clearTimeout(idleTimer)
      process.stdin.off('data', onData)
      process.stdin.off('end', onEnd)
      process.stdin.off('error', onError)
      process.stdin.pause()
      resolve(text)
    }

    const onData = (chunk: string | Buffer) => {
      hasData = true
      clearTimeout(idleTimer)
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }

    const onEnd = () => {
      const text = Buffer.concat(chunks).toString('utf8')
      finish(text.length > 0 ? text : undefined)
    }

    const onError = () => finish(undefined)

    const idleTimer = setTimeout(() => {
      if (!hasData && !forceRead) finish(undefined)
    }, IMPLICIT_FIRST_BYTE_TIMEOUT_MS)

    process.stdin.on('data', onData)
    process.stdin.once('end', onEnd)
    process.stdin.once('error', onError)
    process.stdin.resume()
  })
}

/**
 * Resolves the text body for `notes create|edit|append`:
 *   --content <text>      literal text
 *   --content -  /  --stdin   force-read stdin
 *   (nothing)             implicit piped stdin, only when running as a real process (no injected io)
 */
export async function resolveBodyInput(
  runtime: CliRuntimeOptions,
  options: { content?: string; stdin?: boolean }
): Promise<string | undefined> {
  if (options.content === '-') {
    return runtime.stdinText ?? (await readNonTtyStdin(true)) ?? ''
  }
  if (options.content !== undefined) return options.content
  if (runtime.stdinText !== undefined) return runtime.stdinText
  if (options.stdin) return (await readNonTtyStdin(true)) ?? ''
  if (runtime.io === undefined) return readNonTtyStdin(false)
  return undefined
}
