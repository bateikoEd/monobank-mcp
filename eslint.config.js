import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const BUILTIN_ERRORS =
  '/^(Error|TypeError|RangeError|SyntaxError|ReferenceError|EvalError|URIError|AggregateError)$/';

export default defineConfig([
  {
    ignores: ['dist/', 'coverage/', 'node_modules/', '.planning/', '.claude/'],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // Plain JS config and fixture files are not part of a tsconfig project.
    files: ['**/*.js', '**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // D-08: stdout is the JSON-RPC protocol channel, so only console.error is allowed.
    files: ['src/**/*.ts'],
    rules: {
      'no-console': ['error', { allow: ['error'] }],
    },
  },
  {
    // D-10: the environment is read in one place only.
    files: ['src/**/*.ts'],
    ignores: ['src/config.ts', 'src/index.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message:
            'Only src/config.ts reads the environment (src/index.ts just hands process.env to loadConfig).',
        },
      ],
    },
  },
  {
    // Pitfall 6: the SDK forwards a thrown message verbatim to the model, so tools
    // must throw typed errors from src/errors.ts, never a built-in Error constructor.
    files: ['src/tools/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: `ThrowStatement > NewExpression[callee.name=${BUILTIN_ERRORS}]`,
          message:
            'Throw a typed error from src/errors.ts instead of a built-in Error constructor.',
        },
        {
          selector: `ThrowStatement > CallExpression[callee.name=${BUILTIN_ERRORS}]`,
          message:
            'Throw a typed error from src/errors.ts instead of a built-in Error constructor.',
        },
      ],
    },
  },
  prettier,
]);
