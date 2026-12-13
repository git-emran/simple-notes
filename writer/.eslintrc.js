module.exports = {
  env: {
    browser: true,
    es2021: true,
    node: true
  },
  extends: ['eslint:recommended'],
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: {
      jsx: true
    }
  },
  plugins: ['@typescript-eslint', 'react', 'react-hooks'],
  settings: {
    react: {
      version: 'detect'
    }
  },
  rules: {
    // TypeScript rules
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    '@typescript-eslint/explicit-function-return-type': 'off',
    '@typescript-eslint/no-explicit-any': 'warn',

    // React rules
    'react/react-in-jsx-scope': 'off',
    'react/prop-types': 'off',
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'warn',

    // General rules
    'no-console': 'warn',
    'no-unused-vars': 'off' // Use TypeScript version instead
  },
  overrides: [
    {
      // Architecture boundary: the shared core must stay runtime-neutral (no UI / Electron / app imports)
      files: ['packages/core/src/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['electron', 'electron/*', 'react', 'react/*', 'react-dom', 'react-dom/*', 'ink', 'ink/*'],
                message: '@writr/core must not depend on Electron, React or terminal UI libraries.'
              },
              {
                group: ['**/apps/**', '**/src/main/**', '**/src/renderer/**', '**/src/preload/**'],
                message: '@writr/core must not import from applications.'
              }
            ]
          }
        ],
        'no-restricted-globals': [
          'error',
          { name: 'window', message: '@writr/core must not use browser globals.' },
          { name: 'document', message: '@writr/core must not use browser globals.' },
          { name: 'localStorage', message: '@writr/core must not use browser globals.' }
        ]
      }
    },
    {
      // The CLI/TUI must never pull in the desktop runtime
      files: ['apps/terminal/src/**/*.{ts,tsx}'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['electron', 'electron/*', 'react-dom', 'react-dom/*', 'node-pty', '@codemirror/*', '**/src/main/**', '**/src/renderer/**', '**/src/preload/**'],
                message: 'The terminal app must not depend on desktop-only modules.'
              }
            ]
          }
        ]
      }
    }
  ],
  ignorePatterns: ['node_modules/', 'dist/', 'dist-test/', 'out/', 'release/']
}
