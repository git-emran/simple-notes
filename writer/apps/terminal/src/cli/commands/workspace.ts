import type { Command } from '@commander-js/extra-typings'
import { NotFoundError } from '@writr/core'
import { emit, withContext, type CliEnv } from '../context.js'
import { formatJson, formatTable } from '../formatters.js'

const joinArgs = (parts: string[] | undefined): string => (parts ?? []).join(' ').trim()

export function registerWorkspace(program: Command, env: CliEnv): void {
  const { io, theme } = env
  const ws = program.command('workspace').alias('workspaces').description('Manage note vaults (workspaces)')

  ws.command('list')
    .alias('ls')
    .description('List configured vaults')
    .action(async (_o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const list = await ctx.workspaceService.listWorkspaces()
        if (g.json) return io.stdout(formatJson(list))
        io.stdout(
          formatTable(
            ['ACTIVE', 'NAME', 'PATH'],
            list.map((w) => [
              w.active ? (theme.enabled ? theme.cyan('●') : '*') : '',
              w.active && theme.enabled ? theme.bold(w.name) : w.name,
              theme.dim(w.path)
            ]),
            { theme }
          )
        )
      })
    )

  ws.command('current')
    .description('Show the active vault path')
    .action(async (_o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const current = ctx.workspaceService.getRootDir()
        emit(env, g, { path: current }, current)
      })
    )

  ws.command('add')
    .description('Register a named vault')
    .argument('<name>')
    .argument('<path>')
    .action(async (name, dirPath, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const added = await ctx.workspaceService.addWorkspace(name, dirPath)
        emit(
          env,
          g,
          added,
          theme.ok(`Added workspace "${added.name}" ${theme.dim('->')} ${theme.path(added.path)}`)
        )
      })
    )

  ws.command('switch')
    .description('Switch the active vault (name, path or "default")')
    .argument('<target...>')
    .action(async (target, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const switched = await ctx.workspaceService.switchWorkspace(joinArgs(target))
        emit(
          env,
          g,
          switched,
          theme.ok(`Switched workspace to "${switched.name}" ${theme.dim(`(${switched.path})`)}`)
        )
      })
    )

  ws.command('remove')
    .alias('rm')
    .description('Remove a saved vault registration (files are kept)')
    .argument('<name...>')
    .action(async (name, _o, cmd) =>
      withContext(cmd, env, async (ctx, g) => {
        const target = joinArgs(name)
        const removed = await ctx.workspaceService.removeWorkspace(target)
        if (!removed) throw new NotFoundError(`Workspace "${target}"`)
        emit(env, g, { removed: true, target }, theme.ok(`Removed workspace "${target}"`))
      })
    )
}
