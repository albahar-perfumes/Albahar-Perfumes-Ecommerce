import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'node_modules']),
  {
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
    ],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // Type augmentations (declare global { namespace Express {...} }) are idiomatic.
      '@typescript-eslint/no-namespace': ['error', { allowDeclarations: true }],
      // Intentional swallow-catches on optional network/DDL work.
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Seed descriptions contain Arabic text and emoji with legitimate non-ASCII spacing.
      'no-irregular-whitespace': 'off',
    },
  },
])
