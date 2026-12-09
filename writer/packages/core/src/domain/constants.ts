export const appDirectoryName = 'Writr'
export const fileEncoding = 'utf8'

export const autoSavingTime = 3000
export const welcomeNoteFileName = 'Welcome.md'

export const WRITR_META_DIR_NAME = '.writr'
export const KANBAN_FILE_NAME = 'kanban.json'
export const METADATA_FILE_NAME = 'metadata.json'
export const VAULT_CONFIG_FILE_NAME = 'vault-config.json'

export const SUPPORTED_FILE_EXTENSIONS = new Set([
  '.md',
  '.markdown',
  '.txt',
  '.canvas',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.py',
  '.sh',
  '.bash',
  '.zsh',
  '.json',
  '.css',
  '.scss',
  '.html',
  '.htm',
  '.xml',
  '.sql',
  '.php',
  '.java',
  '.cpp',
  '.c',
  '.h',
  '.hpp',
  '.rs',
  '.go',
  '.yaml',
  '.yml',
  '.toml',
  '.env',
  '.csv'
])

export const IGNORED_DIRECTORY_NAMES = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'out',
  'build',
  '.next',
  '.cache',
  '.turbo',
  '.writr'
])
