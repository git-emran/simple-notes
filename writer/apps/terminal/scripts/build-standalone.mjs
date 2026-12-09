import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Bundles apps/terminal/dist/bin.js into a standalone native executable using Bun,
// stubbing ink's optional dev-only `react-devtools-core` import when omitted in production.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'writr-bun-compile-'))
try {
  const entryBundle = path.join(tmpDir, 'writr.bundle.mjs')
  const buildPlugin = path.join(tmpDir, 'build.mjs')
  const outBinary = process.env.OUT_FILE
    ? path.resolve(process.env.OUT_FILE)
    : path.resolve('dist', process.platform === 'win32' ? 'writr.exe' : 'writr')

  fs.writeFileSync(
    buildPlugin,
    `
import path from 'node:path';
const result = await Bun.build({
  entrypoints: [path.resolve('src/bin.ts')],
  target: 'bun',
  plugins: [
    {
      name: 'stub-react-devtools',
      setup(build) {
        build.onResolve({ filter: /^react-devtools-core$/ }, () => ({
          path: 'react-devtools-core',
          namespace: 'devtools-stub'
        }));
        build.onLoad({ filter: /.*/, namespace: 'devtools-stub' }, () => ({
          contents: 'export default undefined;',
          loader: 'js'
        }));
      }
    }
  ]
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
await Bun.write(${JSON.stringify(entryBundle)}, await result.outputs[0].text());
`
  )

  const bunExe = process.env.BUN_EXE || 'bun'
  const r1 = spawnSync(bunExe, ['run', buildPlugin], { stdio: 'inherit' })
  if (r1.status !== 0) process.exit(r1.status ?? 1)

  const compileArgs = ['build', entryBundle, '--compile', '--outfile', outBinary]
  if (process.env.BUN_TARGET?.trim()) {
    compileArgs.push('--target', process.env.BUN_TARGET.trim())
  }
  const r2 = spawnSync(bunExe, compileArgs, { stdio: 'inherit' })
  process.exit(r2.status ?? 1)
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
