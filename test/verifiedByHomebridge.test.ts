import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLATFORM_NAME } from '../src/settings';

/**
 * Checks that can be automated from the list of requirements for the "Verified by Homebridge" badge
 * (https://github.com/homebridge/plugins/wiki/Verified-Plugins). The list and what each line means for this
 * plugin is in `specs/delivery.md`. A failing test here means the plugin may lose its verified status.
 */
const root = join(__dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const pkg = JSON.parse(read('package.json'));
const schema = JSON.parse(read('config.schema.json'));

/** All `.ts` files below `dir`, as paths relative to the repository root. */
const sourceFiles = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true })
    .flatMap(entry => entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : entry.name.endsWith('.ts') ? [join(dir, entry.name)] : []);

/** The code of a file without comments, so a URL in a comment does not count as a network call. */
const codeOf = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('Verified by Homebridge: package', () => {
    it('is a Homebridge plugin that says it publishes over HAP', () => {
        expect(pkg.keywords).toContain('homebridge-plugin');
        expect(pkg.keywords).toContain('supports-hap');
    });

    it('runs the supported Node LTS lines and Homebridge 2', () => {
        // Node 22, 24 and 26 are the lines the Homebridge team supports. The range may be wider, never narrower.
        for (const major of [22, 24, 26]) {
            expect(pkg.engines.node, `Node ${major}`).toMatch(new RegExp(`\\^${major}\\.`));
        }
        expect(pkg.engines.homebridge).toMatch(/^\^2\./);
    });

    it('has no install-time scripts that could change the user\'s system', () => {
        for (const name of ['preinstall', 'install', 'postinstall']) {
            expect(pkg.scripts[name], name).toBeUndefined();
        }
    });

    it('ships the settings form, the custom UI and the compiled code', () => {
        expect(pkg.files).toEqual(expect.arrayContaining(['dist', 'config.schema.json', 'homebridge-ui']));
        expect(pkg.main).toBe('dist/index.js');
    });

    it('has issues enabled on GitHub (a link to them exists)', () => {
        expect(pkg.bugs.url).toMatch(/github\.com\/.+\/issues/);
    });
});

describe('Verified by Homebridge: settings form', () => {
    it('is a platform form for this plugin\'s platform, and only one platform block can exist', () => {
        expect(schema.pluginType).toBe('platform');
        expect(schema.pluginAlias).toBe(PLATFORM_NAME);
        expect(schema.singular).toBe(true);
    });

    it('does not load pictures from another site', () => {
        expect(schema.headerDisplay ?? '').not.toMatch(/<img/i);
        expect(read('homebridge-ui/public/index.html')).not.toMatch(/\s(src|href)="https?:\/\/[^"]+\.(png|jpe?g|gif|svg|js|css)"/i);
    });
});

describe('Verified by Homebridge: code', () => {
    const files = sourceFiles('src');

    it('only talks to the internet in the cloud login (no tracking, no analytics)', () => {
        const callers = files.filter(file => /\bfetch\(|node:https?|from ['"]https?['"]|https?:\/\//.test(codeOf(file)));

        expect(callers).toEqual([join('src', 'discovery', 'cloudLogin.ts')]);
    });

    it('does not write files (everything it keeps lives in the Homebridge cache)', () => {
        const writers = files.filter(file => /node:fs|from ['"]fs['"]|require\(['"]fs['"]\)/.test(codeOf(file)));

        expect(writers).toEqual([]);
    });

    it('does not take over the process (no exit, no global error handlers)', () => {
        const offenders = files.filter(file => /process\.(exit|on)\(|process\.once\(/.test(codeOf(file)));

        expect(offenders).toEqual([]);
    });
});
