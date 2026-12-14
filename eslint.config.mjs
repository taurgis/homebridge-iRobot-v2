import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// One code style everywhere: 4 spaces, single quotes, semicolons, trailing commas.
const style = {
    'quotes': ['warn', 'single'],
    'indent': ['warn', 4, { SwitchCase: 1 }],
    'semi': ['warn', 'always'],
    'comma-dangle': ['warn', 'always-multiline'],
    'eqeqeq': 'warn',
    'curly': ['warn', 'all'],
    'prefer-arrow-callback': 'warn',
    'max-len': ['warn', 180],
    'no-trailing-spaces': 'warn',
    'no-multiple-empty-lines': 'error',
};

export default tseslint.config(
    { ignores: ['**/*.d.ts', 'dist', 'docs', 'node_modules', 'coverage', 'docker'] },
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

            'no-console': 'warn',
            ...style,

            // Names: PascalCase for types, camelCase for the rest, UPPER_CASE for constants.
            // A boolean variable should read as a question (`isX`, `hasX`, `canX`, ...), but this only warns.
            '@typescript-eslint/naming-convention': [
                'warn',
                { selector: 'typeLike', format: ['PascalCase'] },
                { selector: 'variable', format: ['camelCase', 'UPPER_CASE', 'PascalCase'], leadingUnderscore: 'allow' },
                { selector: 'function', format: ['camelCase'] },
                { selector: 'parameter', format: ['camelCase', 'PascalCase'], leadingUnderscore: 'allow' },
                {
                    // Only local variables: parameters and properties often follow the robot's protocol or Homebridge's API.
                    selector: 'variable',
                    types: ['boolean'],
                    format: ['PascalCase'],
                    prefix: ['is', 'has', 'can', 'should', 'did', 'was', 'will', 'does', 'are'],
                },
            ],
        },
    },
    {
        // Tests, the mock robot and scripts: same style, no type information needed.
        files: ['test/**/*.ts', 'tools/**/*.mjs', 'scripts/**/*.mjs', '*.mjs', '*.mts'],
        languageOptions: { globals: { ...globals.node, ...globals.browser } },
        rules: {
            ...style,
            '@typescript-eslint/no-explicit-any': 'off',
        },
    },
);
