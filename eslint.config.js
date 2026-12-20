import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // server/ is its own package with its own ESLint config.
  globalIgnores(['dist', 'server']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    // src/shared runs in the browser and on the server (DEC-038): no DOM,
    // no React, no app code. Tests run under jsdom and are exempt.
    files: ['src/shared/**/*.ts'],
    ignores: ['src/shared/**/*.test.ts'],
    languageOptions: { globals: { ...globals.es2025, ...globals['shared-node-browser'] } },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react-*',
                'react/*',
                '@tanstack/react-*',
                'zustand',
                'zustand/*',
                'radix-ui',
                'sonner',
                'lucide-react',
                'html-to-image',
                'exceljs',
                '@/components/*',
                '@/features/*',
                '@/stores/*',
                '@/hooks/*',
                '@/lib/*',
                '@/pages/*',
                '@/app/*',
                '@/mocks/*',
                '@/services/*',
              ],
              message:
                'src/shared يعمل في المتصفح والخادم: لا React ولا DOM ولا كود التطبيق.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'document',
          'localStorage',
          'sessionStorage',
          'navigator',
          'location',
          'history',
          'alert',
          'confirm',
          'prompt',
          'self',
          'HTMLElement',
          'Element',
          'Node',
          'Event',
          'FileReader',
          'Image',
        ].map((name) => ({
          name,
          message: 'src/shared لا يستعمل DOM (يعمل أيضاً في الخادم).',
        })),
      ],
    },
  },
  {
    // UI kit files export variants/hooks next to components (shadcn convention).
    files: ['src/components/ui/**/*.{ts,tsx}'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
])
