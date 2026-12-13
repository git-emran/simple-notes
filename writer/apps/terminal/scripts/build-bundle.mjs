/* eslint-disable no-console */
// Bundles the whole CLI/TUI (including @writr/core, ink, react, commander) into ONE ESM file.
// That file is both the npm `bin` and the input of the Bun standalone compile, so every
// distribution channel ships exactly the same code and needs no runtime dependencies.
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const appDir = path.resolve(here, '..')
const coreEntry = path.resolve(appDir, '../../packages/core/src/index.ts')
const outFile = path.resolve(appDir, process.env.BUNDLE_OUT || 'dist/writr.mjs')
const metaFile = path.resolve(appDir, 'dist/bundle-meta.json')

// ink only imports react-devtools-core when DEV=true; it is not installed, so stub it.
const stubDevtools = {
  name: 'stub-react-devtools-core',
  setup(b) {
    b.onResolve({ filter: /^react-devtools-core$/ }, () => ({
      path: 'react-devtools-core',
      namespace: 'devtools-stub'
    }))
    b.onLoad({ filter: /.*/, namespace: 'devtools-stub' }, () => ({
      contents: 'export default undefined;',
      loader: 'js'
    }))
  }
}

fs.mkdirSync(path.dirname(outFile), { recursive: true })

const result = await build({
  entryPoints: [path.resolve(appDir, 'src/bin.ts')],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  jsx: 'automatic',
  alias: { '@writr/core': coreEntry },
  plugins: [stubDevtools],
  metafile: true,
  legalComments: 'none',
  logLevel: 'warning',
  banner: {
    js: [
      "import { createRequire as __writrCreateRequire } from 'node:module';",
      'const require = __writrCreateRequire(import.meta.url);'
    ].join('\n')
  }
})

fs.writeFileSync(metaFile, JSON.stringify(result.metafile))
if (process.platform !== 'win32') fs.chmodSync(outFile, 0o755)

const kb = (fs.statSync(outFile).size / 1024).toFixed(0)
console.log(`bundled ${path.relative(process.cwd(), outFile)} (${kb} kB)`)
