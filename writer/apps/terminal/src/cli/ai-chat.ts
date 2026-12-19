import readline from 'node:readline'
import { streamWithAi, type WritrContext } from '@writr/core'
import type { CliEnv } from './context.js'
import { createSpinner, shouldUseColor } from './theme.js'

export interface ChatTurn {
  role: 'user' | 'assistant'
  text: string
}

export interface AttachedNote {
  path: string
  relativePath: string
  content: string
  lastEditTime: number
}

export interface ChatState {
  model: string
  systemPrompt?: string
  note: AttachedNote | null
  history: ChatTurn[]
  lastAssistantReply: string | null
}

const MAX_HISTORY_TURNS = 16

export function formatChatContext(state: Pick<ChatState, 'systemPrompt' | 'note' | 'history'>): string {
  const sections: string[] = []
  if (state.systemPrompt?.trim()) {
    sections.push(`System instructions:\n${state.systemPrompt.trim()}`)
  }
  if (state.note) {
    sections.push(`Attached note (${state.note.relativePath}):\n${state.note.content}`)
  }
  const recent = state.history.slice(-MAX_HISTORY_TURNS)
  if (recent.length > 0) {
    const transcript = recent
      .map((turn) => `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.text}`)
      .join('\n\n')
    sections.push(`Conversation so far:\n${transcript}`)
  }
  return sections.join('\n\n---\n\n')
}

export function formatChatHelp(theme: CliEnv['theme']): string {
  const cmd = (name: string, desc: string) => `  ${theme.cyan(name.padEnd(20))} ${theme.dim(desc)}`
  return [
    theme.heading('Chat Commands'),
    cmd('/help', 'Show this command list'),
    cmd('/note <note|clear>', 'Attach a vault note as context (or clear it)'),
    cmd('/model <id>', 'Switch the active OpenRouter model'),
    cmd('/save <title>', 'Save the last reply as a new note'),
    cmd('/append', 'Append the last reply to the attached note'),
    cmd('/history', 'Show conversation turn count'),
    cmd('/clear', 'Clear conversation history'),
    cmd('/exit, /quit', 'Exit the chat session')
  ].join('\n')
}

export interface SlashResult {
  exit?: boolean
  output?: string
}

export async function handleSlashCommand(
  rawLine: string,
  state: ChatState,
  env: CliEnv,
  openVault: <T>(fn: (ctx: WritrContext) => Promise<T>) => Promise<T>
): Promise<SlashResult> {
  const { theme } = env
  const trimmed = rawLine.trim()
  const spaceIdx = trimmed.indexOf(' ')
  const cmd = (spaceIdx >= 0 ? trimmed.slice(0, spaceIdx) : trimmed).toLowerCase()
  const arg = spaceIdx >= 0 ? trimmed.slice(spaceIdx + 1).trim() : ''

  switch (cmd) {
    case '/exit':
    case '/quit':
    case '/q':
      return { exit: true }

    case '/help':
    case '/?':
      return { output: formatChatHelp(theme) }

    case '/clear':
      state.history = []
      state.lastAssistantReply = null
      return { output: theme.ok('Conversation history cleared.') }

    case '/history': {
      const userCount = state.history.filter((t) => t.role === 'user').length
      const assistantCount = state.history.filter((t) => t.role === 'assistant').length
      return {
        output: theme.dim(
          `${userCount} prompt${userCount === 1 ? '' : 's'}, ${assistantCount} repl${assistantCount === 1 ? 'y' : 'ies'} (model: ${state.model}${state.note ? `, note: ${state.note.relativePath}` : ''})`
        )
      }
    }

    case '/model':
      if (!arg) return { output: `Current model: ${theme.cyan(state.model)}` }
      state.model = arg
      return { output: theme.ok(`Switched model to ${theme.cyan(arg)}`) }

    case '/note': {
      if (!arg) {
        return {
          output: state.note
            ? `Attached note: ${theme.path(state.note.relativePath)}`
            : theme.dim('No note attached. Usage: /note <note|clear>')
        }
      }
      if (arg.toLowerCase() === 'clear') {
        state.note = null
        return { output: theme.ok('Detached note context.') }
      }
      const doc = await openVault((ctx) => ctx.notesService.getNote(arg))
      state.note = {
        path: doc.path,
        relativePath: doc.relativePath,
        content: doc.content,
        lastEditTime: doc.lastEditTime
      }
      return { output: theme.ok(`Attached ${theme.path(doc.relativePath)}`) }
    }

    case '/save': {
      if (!state.lastAssistantReply) {
        return { output: theme.warn('No reply to save yet.') }
      }
      if (!arg) {
        return { output: theme.warn('Usage: /save <note title>') }
      }
      const reply = state.lastAssistantReply
      const created = await openVault((ctx) =>
        ctx.notesService.createNote({ name: arg, content: `${reply.trimEnd()}\n` })
      )
      return { output: theme.ok(`Saved reply to ${theme.path(created.relativePath)}`) }
    }

    case '/append': {
      if (!state.lastAssistantReply) {
        return { output: theme.warn('No reply to append yet.') }
      }
      if (!state.note) {
        return { output: theme.warn('No note attached. Use /note <note> first.') }
      }
      const targetPath = state.note.path
      const reply = state.lastAssistantReply
      const saved = await openVault(async (ctx) => {
        const doc = await ctx.notesService.getNote(targetPath)
        const sep = doc.content === '' || doc.content.endsWith('\n') ? '' : '\n'
        const nextContent = `${doc.content}${sep}${reply.trimEnd()}\n`
        const res = await ctx.notesService.saveNote({
          path: doc.path,
          content: nextContent,
          expectedMtimeMs: doc.lastEditTime
        })
        return { relativePath: doc.relativePath, content: nextContent, lastEditTime: res.lastEditTime }
      })
      state.note = {
        path: targetPath,
        relativePath: saved.relativePath,
        content: saved.content,
        lastEditTime: saved.lastEditTime
      }
      return { output: theme.ok(`Appended reply to ${theme.path(saved.relativePath)}`) }
    }

    default:
      return { output: theme.warn(`Unknown command "${cmd}". Type /help for available commands.`) }
  }
}

export interface AiChatSessionOptions {
  apiKey: string
  model: string
  systemPrompt?: string
  initialNote?: AttachedNote | null
  noColorFlag?: boolean
  openVault: <T>(fn: (ctx: WritrContext) => Promise<T>) => Promise<T>
  streamFn?: typeof streamWithAi
}

export async function runAiChatSession(env: CliEnv, options: AiChatSessionOptions): Promise<void> {
  const { io, theme } = env
  const write = io.write ?? ((text: string) => void process.stdout.write(text))
  const stream = options.streamFn ?? streamWithAi

  const state: ChatState = {
    model: options.model,
    systemPrompt: options.systemPrompt,
    note: options.initialNote ?? null,
    history: [],
    lastAssistantReply: null
  }

  const width = Math.max(40, Math.min(72, (process.stdout.columns ?? 60) - 2))
  io.stdout(
    [
      `${theme.heading('◆ Writr AI Chat')}  ${theme.dim(`(${state.model})`)}`,
      state.note ? theme.dim(`Note context: ${state.note.relativePath}`) : '',
      theme.dim('Type /help for commands, /exit to quit. Ctrl+C stops a streaming reply.'),
      theme.rule(width)
    ]
      .filter(Boolean)
      .join('\n')
  )

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
    prompt: theme.enabled ? `\n\x1b[36m›\x1b[39m ` : '\n> '
  })

  let activeAbort: AbortController | null = null
  let isStreaming = false
  let closed = false

  rl.on('SIGINT', () => {
    if (isStreaming && activeAbort) {
      activeAbort.abort()
      return
    }
    closed = true
    rl.close()
  })

  const ask = (): Promise<string | null> =>
    new Promise((resolve) => {
      if (closed) return resolve(null)
      const onLine = (line: string) => {
        rl.off('close', onClose)
        resolve(line)
      }
      const onClose = () => {
        rl.off('line', onLine)
        resolve(null)
      }
      rl.once('line', onLine)
      rl.once('close', onClose)
      rl.prompt()
    })

  try {
    while (!closed) {
      const raw = await ask()
      if (raw === null) break
      const line = raw.trim()
      if (!line) continue

      if (line.startsWith('/')) {
        try {
          const result = await handleSlashCommand(line, state, env, options.openVault)
          if (result.output) io.stdout(result.output)
          if (result.exit) break
        } catch (err) {
          io.stderr(theme.err(err instanceof Error ? err.message : String(err)))
        }
        continue
      }

      const context = formatChatContext(state)
      const spin = createSpinner(`Thinking with ${state.model}...`, {
        enabled: theme.enabled && shouldUseColor(Boolean(process.stderr.isTTY), options.noColorFlag === true)
      })
      const ac = new AbortController()
      activeAbort = ac
      isStreaming = true

      let reply = ''
      let gotFirstChunk = false
      const failure = await new Promise<string | undefined>((resolve) => {
        void stream(
          { model: state.model, prompt: line, content: context, apiKey: options.apiKey },
          (chunk) => {
            if (!gotFirstChunk) {
              gotFirstChunk = true
              spin.stop()
            }
            reply += chunk
            write(chunk)
          },
          () => resolve(undefined),
          (error) => resolve(error),
          ac.signal
        )
      }).finally(() => {
        spin.stop()
        activeAbort = null
        isStreaming = false
      })

      if (ac.signal.aborted) {
        io.stdout(theme.dim(reply ? '\n[stopped]' : '[stopped]'))
        continue
      }
      if (failure) {
        io.stderr(theme.err(failure))
        continue
      }
      if (!reply.endsWith('\n')) write('\n')
      state.history.push({ role: 'user', text: line }, { role: 'assistant', text: reply })
      state.lastAssistantReply = reply
    }
  } finally {
    rl.close()
    io.stdout(theme.dim('Bye.'))
  }
}
