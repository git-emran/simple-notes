import fs from 'node:fs/promises'
import type { Command } from '@commander-js/extra-typings'
import { listFreeAiModels, streamWithAi, ValidationError } from '@writr/core'
import { readConfig, resolveAiKey } from '../config-store.js'
import { runAiChatSession, type AttachedNote } from '../ai-chat.js'
import { emit, globalsOf, withContext, type CliEnv } from '../context.js'
import { formatJson, formatTable } from '../formatters.js'
import { readNonTtyStdin } from '../stdin.js'
import { createSpinner, shouldUseColor } from '../theme.js'

const joinArgs = (parts: string[] | undefined): string => (parts ?? []).join(' ').trim()

export function registerAi(program: Command, env: CliEnv): void {
  const { io, runtime, theme } = env
  const ai = program
    .command('ai')
    .description('Generate text with OpenRouter (key: OPENROUTER_API_KEY or `writr config set ai.key`)')

  ai.command('models')
    .description('List free OpenRouter models')
    .action(async (_o, cmd) => {
      const g = globalsOf(cmd)
      const spin = createSpinner('Fetching free OpenRouter models...', {
        enabled: !g.json && theme.enabled && shouldUseColor(Boolean(process.stderr.isTTY), g.color === false)
      })
      try {
        const models = await listFreeAiModels(await resolveAiKey(runtime))
        spin.stop()
        if (g.json) return io.stdout(formatJson(models))
        if (models.length === 0) return io.stdout(theme.dim('No free models returned.'))
        io.stdout(
          formatTable(
            ['MODEL', 'NAME'],
            models.map((m) => [theme.cyan(m.id), m.name]),
            { theme }
          )
        )
      } catch (err) {
        spin.stop()
        throw err
      }
    })

  ai.command('run')
    .description('Run a prompt, optionally over a note, and stream the result')
    .argument('<prompt...>', 'instruction for the model')
    .option('-m, --model <id>', 'model id (default: config ai.model or WRITR_AI_MODEL)')
    .option('--note <note>', 'use this note as the context')
    .option('--content <text>', 'use this text as the context ("-" reads stdin)')
    .option('--append', 'append the result to --note')
    .option('--out <file>', 'also write the result to a file')
    .action(async (promptParts, opts, cmd) => {
      const g = globalsOf(cmd)
      const prompt = joinArgs(promptParts)
      const apiKey = await resolveAiKey(runtime)
      if (!apiKey) {
        throw new ValidationError('No API key: set OPENROUTER_API_KEY or run `writr config set ai.key <key>`.')
      }
      const model = opts.model ?? process.env.WRITR_AI_MODEL?.trim() ?? (await readConfig(runtime))['ai.model']
      if (!model) {
        throw new ValidationError('No model: pass --model, set WRITR_AI_MODEL, or `writr config set ai.model <id>` (see `writr ai models`).')
      }
      if (opts.append && !opts.note) throw new ValidationError('--append requires --note <note>.')

      let context = ''
      let notePath: string | undefined
      if (opts.note) {
        await withContext(cmd, env, async (ctx) => {
          const doc = await ctx.notesService.getNote(opts.note!)
          context = doc.content
          notePath = doc.path
        })
      } else if (opts.content === '-') {
        context = runtime.stdinText ?? (await readNonTtyStdin(true)) ?? ''
      } else if (opts.content !== undefined) {
        context = opts.content
      }

      const write = io.write ?? ((t: string) => void process.stdout.write(t))
      const spin = createSpinner(`Thinking with ${model}...`, {
        enabled: !g.json && theme.enabled && shouldUseColor(Boolean(process.stderr.isTTY), g.color === false)
      })
      const ac = new AbortController()
      const onSigint = () => {
        spin.stop()
        ac.abort()
      }
      process.once('SIGINT', onSigint)

      let text = ''
      let gotFirstChunk = false
      const failure = await new Promise<string | undefined>((resolve) => {
        void streamWithAi(
          { model, prompt, content: context, apiKey },
          (chunk) => {
            if (!gotFirstChunk) {
              gotFirstChunk = true
              spin.stop()
            }
            text += chunk
            if (!g.json) write(chunk)
          },
          () => resolve(undefined),
          (error) => resolve(error),
          ac.signal
        )
      }).finally(() => {
        spin.stop()
        process.off('SIGINT', onSigint)
      })
      if (failure) throw new Error(failure)

      if (!g.json && !text.endsWith('\n')) write('\n')
      if (opts.out) await fs.writeFile(opts.out, text, 'utf8')
      if (opts.append && notePath) {
        await withContext(cmd, env, async (ctx) => {
          const doc = await ctx.notesService.getNote(notePath!)
          const sep = doc.content === '' || doc.content.endsWith('\n') ? '' : '\n'
          await ctx.notesService.saveNote({ path: doc.path, content: `${doc.content}${sep}${text}\n`, expectedMtimeMs: doc.lastEditTime })
        })
      }
      if (g.json) emit(env, g, { model, text, appended: Boolean(opts.append), out: opts.out ?? null }, text)
    })

  ai.command('chat')
    .description('Start an interactive multi-turn AI chat session (supports /note, /save, /append)')
    .option('-m, --model <id>', 'model id (default: config ai.model or WRITR_AI_MODEL)')
    .option('--note <note>', 'attach a note as initial context')
    .option('--system <text>', 'system instructions for the session')
    .action(async (opts, cmd) => {
      const g = globalsOf(cmd)
      const interactive = (runtime.isStdinTTY ?? Boolean(process.stdin.isTTY)) && (runtime.isStdoutTTY ?? io.isTTY)
      if (!interactive) {
        throw new ValidationError('Interactive chat requires a TTY. Use `writr ai run <prompt>` for non-interactive output.')
      }
      const apiKey = await resolveAiKey(runtime)
      if (!apiKey) {
        throw new ValidationError('No API key: set OPENROUTER_API_KEY or run `writr config set ai.key <key>`.')
      }
      const model = opts.model ?? process.env.WRITR_AI_MODEL?.trim() ?? (await readConfig(runtime))['ai.model']
      if (!model) {
        throw new ValidationError('No model: pass --model, set WRITR_AI_MODEL, or `writr config set ai.model <id>` (see `writr ai models`).')
      }

      let initialNote: AttachedNote | null = null
      if (opts.note) {
        initialNote = await withContext(cmd, env, async (ctx) => {
          const doc = await ctx.notesService.getNote(opts.note!)
          return {
            path: doc.path,
            relativePath: doc.relativePath,
            content: doc.content,
            lastEditTime: doc.lastEditTime
          }
        })
      }

      await runAiChatSession(env, {
        apiKey,
        model,
        systemPrompt: opts.system,
        initialNote,
        noColorFlag: g.color === false,
        openVault: (fn) => withContext(cmd, env, (ctx) => fn(ctx))
      })
    })
}
