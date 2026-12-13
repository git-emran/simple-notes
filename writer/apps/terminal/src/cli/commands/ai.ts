import fs from 'node:fs/promises'
import type { Command } from '@commander-js/extra-typings'
import { listFreeAiModels, streamWithAi, ValidationError } from '@writr/core'
import { readConfig, resolveAiKey } from '../config-store.js'
import { emit, globalsOf, withContext, type CliEnv } from '../context.js'
import { formatJson, formatTable } from '../formatters.js'
import { readNonTtyStdin } from '../stdin.js'

const joinArgs = (parts: string[] | undefined): string => (parts ?? []).join(' ').trim()

export function registerAi(program: Command, env: CliEnv): void {
  const { io, runtime } = env
  const ai = program
    .command('ai')
    .description('Generate text with OpenRouter (key: OPENROUTER_API_KEY or `writr config set ai.key`)')

  ai.command('models')
    .description('List free OpenRouter models')
    .action(async (_o, cmd) => {
      const g = globalsOf(cmd)
      const models = await listFreeAiModels(await resolveAiKey(runtime))
      if (g.json) return io.stdout(formatJson(models))
      io.stdout(formatTable(['MODEL', 'NAME'], models.map((m) => [m.id, m.name])))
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
      let text = ''
      const failure = await new Promise<string | undefined>((resolve) => {
        void streamWithAi(
          { model, prompt, content: context, apiKey },
          (chunk) => {
            text += chunk
            if (!g.json) write(chunk)
          },
          () => resolve(undefined),
          (error) => resolve(error),
          new AbortController().signal
        )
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
}
