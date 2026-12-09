/* eslint-disable no-console */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const push = args.includes('--push')
const dryRun = args.includes('--dry-run')
const skipVerify = args.includes('--skip-verify')
const allowDirty = args.includes('--allow-dirty')
const bumpArg = args.find((a) => !a.startsWith('-'))

if (!bumpArg) {
  console.error(
    'Usage: npm run release -- <patch|minor|major|x.y.z> [--dry-run] [--push] [--skip-verify] [--allow-dirty]'
  )
  process.exit(2)
}

const rootDir = process.cwd()
const repoRoot = path.resolve(rootDir, '..')

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
}

function computeNextVersion(current, spec) {
  if (/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(spec)) {
    return spec
  }
  const parts = current.split('-')[0].split('.').map((n) => Number.parseInt(n, 10))
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    throw new Error(`Invalid current version: ${current}`)
  }
  const [major, minor, patch] = parts
  if (spec === 'patch') return `${major}.${minor}.${patch + 1}`
  if (spec === 'minor') return `${major}.${minor + 1}.0`
  if (spec === 'major') return `${major + 1}.0.0`
  throw new Error(`Unsupported version bump "${spec}". Use patch, minor, major, or x.y.z`)
}

const rootPkgPath = path.join(rootDir, 'package.json')
const termPkgPath = path.join(rootDir, 'apps', 'terminal', 'package.json')
const termVersionTsPath = path.join(rootDir, 'apps', 'terminal', 'src', 'version.ts')
const lockfilePath = path.join(rootDir, 'package-lock.json')

const rootPkg = readJson(rootPkgPath)
const currentVersion = rootPkg.version
const nextVersion = computeNextVersion(currentVersion, bumpArg)

if (nextVersion === currentVersion) {
  console.error(`Target version ${nextVersion} matches current version.`)
  process.exit(2)
}

if (!allowDirty && !dryRun) {
  const gitStatus = execFileSync('git', ['-C', repoRoot, 'status', '--porcelain'], {
    encoding: 'utf8'
  }).trim()
  if (gitStatus) {
    console.error(
      'Working tree has uncommitted changes. Commit/stash first or pass --allow-dirty / --dry-run.'
    )
    process.exit(2)
  }
}

console.log(`Preparing unified Desktop + CLI/TUI release: v${currentVersion} -> v${nextVersion}`)

if (!skipVerify) {
  console.log('Running unified verification suite (`npm run verify`)...')
  const verifyRes = spawnSync('npm', ['run', 'verify'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })
  if (verifyRes.status !== 0) {
    process.exit(verifyRes.status ?? 1)
  }
}

if (dryRun) {
  console.log('[dry-run] Verification succeeded. Files that would update:')
  console.log(`  - ${path.relative(rootDir, rootPkgPath)} -> ${nextVersion}`)
  console.log(`  - ${path.relative(rootDir, termPkgPath)} -> ${nextVersion}`)
  console.log(`  - ${path.relative(rootDir, termVersionTsPath)} -> ${nextVersion}`)
  console.log(`  - ${path.relative(rootDir, lockfilePath)} -> ${nextVersion}`)
  console.log(`  - git commit "release: v${nextVersion}" + git tag "v${nextVersion}"`)
  process.exit(0)
}

// 1. Update writer/package.json
rootPkg.version = nextVersion
writeJson(rootPkgPath, rootPkg)

// 2. Update apps/terminal/package.json
const termPkg = readJson(termPkgPath)
termPkg.version = nextVersion
writeJson(termPkgPath, termPkg)

// 3. Update apps/terminal/src/version.ts
fs.writeFileSync(termVersionTsPath, `export const WRITR_VERSION = '${nextVersion}'\n`, 'utf8')

// 4. Keep package-lock.json in sync for npm ci
if (fs.existsSync(lockfilePath)) {
  const lock = readJson(lockfilePath)
  lock.version = nextVersion
  if (lock.packages?.['']) lock.packages[''].version = nextVersion
  if (lock.packages?.['apps/terminal']) lock.packages['apps/terminal'].version = nextVersion
  writeJson(lockfilePath, lock)
}

// 5. Commit & Tag
const filesToStage = [
  'writer/package.json',
  'writer/apps/terminal/package.json',
  'writer/apps/terminal/src/version.ts',
  'writer/package-lock.json'
]
execFileSync('git', ['-C', repoRoot, 'add', ...filesToStage], { stdio: 'inherit' })
execFileSync(
  'git',
  [
    '-C',
    repoRoot,
    'commit',
    '-m',
    `release: v${nextVersion} - desktop and terminal release`
  ],
  { stdio: 'inherit' }
)
execFileSync('git', ['-C', repoRoot, 'tag', `v${nextVersion}`], { stdio: 'inherit' })

console.log(`Created commit and tag v${nextVersion}.`)
if (push) {
  execFileSync('git', ['-C', repoRoot, 'push', 'origin', 'main', '--tags'], {
    stdio: 'inherit'
  })
  console.log(`Pushed main and v${nextVersion} to origin — GitHub release workflow triggered.`)
} else {
  console.log(`Run \`git push origin main --tags\` when ready to publish v${nextVersion}.`)
}
