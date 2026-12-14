import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    { ignores: ['**/*.js', 'dist', 'docs', 'homebridge-ui', 'node_modules', 'coverage'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ['src/**/*.ts'],
        rules: {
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
