#!/usr/bin/env node
import { runCli } from './cli/commands.js'

const exitCode = await runCli(process.argv.slice(2), {
  launchTui: async (options) => {
    const { launchTui } = await import('./tui/app.js')
    return launchTui(options)
  }
})

process.exit(exitCode)
