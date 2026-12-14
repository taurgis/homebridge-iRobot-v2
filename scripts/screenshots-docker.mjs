// Screenshots of the Homebridge UI with the plugin: the accessory tiles, the settings form and the log.
// Run it against the running Docker stack (`npm run docker:up:fleet`, then `npm run test:e2e:fleet` so that six robots exist).
//
//   npm run screenshots [output folder]     (default: screenshots/)
//
// Needs Playwright, which is not a dependency of the plugin: `npm install --no-save playwright && npx playwright install chromium`.

import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, loginInBrowser, mock } from './lib/e2e.mjs';

let chromium;

try {
    ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
    console.error('Playwright is not installed. Run: npm install --no-save playwright && npx playwright install chromium');
    process.exit(1);
}

const folder = process.argv[2] ?? 'screenshots';

mkdirSync(folder, { recursive: true });

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 })).newPage();
const shot = async (name, options = {}) => {
    await page.screenshot({ path: join(folder, `${name}.png`), ...options });
    console.log(`saved ${join(folder, `${name}.png`)}`);
};

await loginInBrowser(page);

// Give the tiles something to show: one robot cleaning, one stuck, one with a full bin and one with a low battery.
await mock(1, '/command', { command: 'start' }).catch(() => undefined);
await mock(1, '/battery', { pct: 64 }).catch(() => undefined);
await mock(4, '/bin', { full: true }).catch(() => undefined);
await mock(5, '/battery', { pct: 9 }).catch(() => undefined);
await mock(5, '/command', { command: 'start' }).catch(() => undefined);
await page.waitForTimeout(3000);

await page.goto(`${BASE}/`);
await page.waitForTimeout(3000);
await shot('01-status');

await page.goto(`${BASE}/accessories`);
await page.waitForTimeout(6000);
await shot('02-accessories', { fullPage: true });

await page.goto(`${BASE}/plugins`);
await page.waitForTimeout(3000);
await page.locator('[data-bs-toggle=dropdown], button.dropdown-toggle').first().click();
await page.getByText('Plugin Config').first().click();
await page.waitForTimeout(5000);
await page.setViewportSize({ width: 1400, height: 2600 });
await shot('03-plugin-settings');

await page.goto(`${BASE}/logs`);
await page.waitForTimeout(4000);
await shot('06-logs');

await browser.close();
