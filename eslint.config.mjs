import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    { ignores: ['**/*.js', 'dist', 'docs', 'homebridge-ui', 'node_modules', 'coverage'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        // Rules that need type information (they read tsconfig.json) only apply to the plugin source.
        files: ['src/**/*.ts'],
        extends: [tseslint.configs.recommendedTypeChecked],
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
        rules: {
            // A promise that nobody awaits or catches hides its error: it becomes an unhandled rejection.
            '@typescript-eslint/no-floating-promises': 'error',
            // Homebridge passes `any`-typed values in several callbacks; the rest of the typed rules stay on.
            '@typescript-eslint/no-unsafe-assignment': 'warn',
            '@typescript-eslint/no-unsafe-member-access': 'warn',
            '@typescript-eslint/no-unsafe-call': 'warn',
            '@typescript-eslint/no-unsafe-argument': 'warn',
            '@typescript-eslint/no-unsafe-return': 'warn',
            '@typescript-eslint/require-await': 'off',

            'quotes': ['warn', 'single'],
            'indent': ['warn', 4, { SwitchCase: 1 }],
            'comma-dangle': ['warn', 'always-multiline'],
            'eqeqeq': 'warn',
            'curly': ['warn', 'all'],
            'prefer-arrow-callback': 'warn',
            'max-len': ['warn', 180],
            'no-console': 'warn',
            'no-trailing-spaces': 'warn',
            'no-multiple-empty-lines': 'error',
        },
    },
);
