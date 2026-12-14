// Shared helpers for the Docker end-to-end scripts (`e2e-docker.mjs`, `e2e-fleet.mjs`, `screenshots-docker.mjs`).
// They drive Homebridge through its UI API (the same way the Home app would drive it through HomeKit) and poke the
// mock robots through their control API (see `tools/mock-roomba/README.md`).

import { execFileSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';

export const BASE = process.env.HOMEBRIDGE_URL ?? 'http://localhost:8581';

/** The control API of mock number `n` (1 is the default robot, 2 to 6 are the fleet), published on 127.0.0.1:900n. */
const controlUrl = (n) => `http://127.0.0.1:${9000 + n}`;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const USER = { username: 'admin', password: 'admin', name: 'Admin', admin: true };
let token;

async function login() {
    // A fresh Homebridge has no user. Create one (this fails with 403 once a user exists, which is fine), then log in.
    await fetch(`${BASE}/api/setup-wizard/create-first-user`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(USER) });

    const response = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(USER) });

    if (!response.ok) {
        throw new Error(`Login failed with ${response.status}`);
    }
    return (await response.json()).access_token;
}

/** Call the Homebridge UI API. Logs in on the first call. */
export async function api(path, options) {
    token ??= await login();

    const response = await fetch(`${BASE}${path}`, { headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, ...options });

    if (!response.ok) {
        throw new Error(`${options?.method ?? 'GET'} ${path} failed with ${response.status}`);
    }
    return response.json();
}

/** Log in to the Homebridge UI in a Playwright page. */
export async function loginInBrowser(page) {
    await page.goto(`${BASE}/login`);
    await page.locator('input[type=text]').first().fill(USER.username);
    await page.locator('input[type=password]').first().fill(USER.password);
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

/** Poll `probe` until it returns something truthy; fail with `description` after `timeoutMs`. */
export async function waitFor(description, probe, timeoutMs = 120000) {
    const deadline = Date.now() + timeoutMs;
    let last;

    while (Date.now() < deadline) {
        try {
            const value = await probe();

            if (value) {
                console.log(`ok: ${description}`);
                return value;
            }
        } catch (error) {
            last = error;
        }
        await sleep(1000);
    }
    throw new Error(`Timed out waiting for: ${description}${last ? ` (${last.message})` : ''}`);
}

/** Check that something stays true for `holdMs` (for "nothing happens" scenarios). */
export async function expectStays(description, probe, holdMs = 6000) {
    const deadline = Date.now() + holdMs;

    while (Date.now() < deadline) {
        if (!(await probe())) {
            throw new Error(`Did not stay true: ${description}`);
        }
        await sleep(500);
    }
    console.log(`ok: ${description}`);
}

// --- Homebridge accessories -------------------------------------------------------------------------------------------

export const accessories = () => api('/api/accessories');

/** Find one HomeKit service by its name, for example `Roomba j7` or `Roomba j7 Battery`. */
export async function service(name) {
    return (await accessories()).find((a) => a.serviceName === name);
}

/** Read a characteristic (the last value the Homebridge UI knows). `undefined` for a service that is missing. */
export async function value(name, type) {
    return (await service(name))?.serviceCharacteristics.find((c) => c.type === type)?.value;
}

/**
 * Write a characteristic, as the Home app does.
 *
 * @returns Whether HomeKit answers "no response" (status -70402) afterwards. That is how the Homebridge UI API shows that
 *   the robot could not be reached: the write itself is answered with 200 either way.
 */
export async function setValue(name, type, newValue) {
    const accessory = await service(name);

    if (!accessory) {
        throw new Error(`No HomeKit service called ${name}`);
    }

    await api(`/api/accessories/${accessory.uniqueId}`, { method: 'PUT', body: JSON.stringify({ characteristicType: type, value: newValue }) });

    // The answer to the write does not carry the status. Reading this one accessory does (the list of all accessories is cached).
    return (await api(`/api/accessories/${accessory.uniqueId}`)).serviceCharacteristics.some((c) => c.status === NO_RESPONSE);
}

const NO_RESPONSE = -70402;

// --- The mock robots ---------------------------------------------------------------------------------------------------

/** Call the control API of mock `n`. `GET /status` returns the robot state, `GET /cloud-status` the state of the mock cloud, every other route is a POST. */
export async function mock(n, path, body) {
    const isRead = path === '/status' || path === '/cloud-status';
    const response = await fetch(`${controlUrl(n)}${path}`, {
        method: isRead ? 'GET' : 'POST',
        body: isRead ? undefined : JSON.stringify(body ?? {}),
    });

    return response.json();
}

export const phase = async (n) => (await mock(n, '/status')).state.cleanMissionStatus.phase;

// --- Homebridge itself -------------------------------------------------------------------------------------------------

/** The robots section of the plugin config, replaced by `roombas`. Homebridge restarts to read it. */
export async function setRobots(roombas, extra = {}) {
    const config = await api('/api/config-editor');
    const platform = config.platforms.find((p) => p.platform === 'iRobotPlatform');

    Object.assign(platform, extra, { roombas });
    await api('/api/config-editor', { method: 'POST', body: JSON.stringify(config) });
    await restartHomebridge();
}

export async function restartHomebridge() {
    await api('/api/server/restart', { method: 'PUT', body: '{}' });
    await sleep(5000);
    await waitFor('Homebridge is back after a restart', async () => (await api('/api/status/homebridge')).status === 'ok');
}

/** The Homebridge log of the last `seconds` seconds, ANSI colours removed. Needs the Docker CLI. */
export function logSince(seconds) {
    const text = execFileSync('docker', ['compose', 'logs', '--no-color', '--since', `${seconds}s`, 'homebridge'], { encoding: 'utf8' });

    return stripVTControlCharacters(text);
}

export const ROBOTS = [
    { n: 1, name: 'Mock Roomba', blid: 'MOCKBLID0001', model: 'i7' },
    { n: 2, name: 'Roomba j7', blid: 'MOCKBLID0002', model: 'j7' },
    { n: 3, name: 'Roomba s9', blid: 'MOCKBLID0003', model: 's9' },
    { n: 4, name: 'Roomba 980', blid: 'MOCKBLID0004', model: '980' },
    { n: 5, name: 'Roomba 690', blid: 'MOCKBLID0005', model: '690' },
    { n: 6, name: 'Roomba m6', blid: 'MOCKBLID0006', model: 'm6' },
];

export const robotConfig = (robot) => ({ name: robot.name, blid: robot.blid, password: 'mock-password', autoConfig: true });

// --- Scenarios -----------------------------------------------------------------------------------------------------------

const scenarios = [];

/** Register one scenario: a title and an async function that throws when something is wrong. */
export function scenario(title, run) {
    scenarios.push({ title, run });
}

/**
 * Run the registered scenarios one after the other. A failing scenario does not stop the rest: every scenario starts by
 * putting the stack in a known state, so one failure should not hide the others. Set `E2E_ONLY=text` to run only the
 * scenarios whose title contains the text. Exits with code 1 when anything failed.
 */
export async function runScenarios(suite) {
    const only = process.env.E2E_ONLY?.toLowerCase();
    const failed = [];
    const selected = scenarios.filter((s) => !only || s.title.toLowerCase().includes(only));

    for (const { title, run } of selected) {
        console.log(`\n# ${title}`);

        try {
            await run();
        } catch (error) {
            console.error(`FAILED: ${title}\n  ${error.stack ?? error.message}`);
            failed.push(title);
        }
    }

    console.log(`\n${suite}: ${selected.length - failed.length} of ${selected.length} scenarios passed`);
    if (failed.length > 0) {
        console.error(`Failed:\n${failed.map((t) => `  - ${t}`).join('\n')}`);
        process.exit(1);
    }
}

// --- Helpers shared by the scenario suites -----------------------------------------------------------------------------

/**
 * Replace the whole platform block of the config (not just the robots) and restart Homebridge.
 * `settings` are the options of the plugin, for example `{ manualDiscovery: true, roombas: [...], offAction: 'stop:none' }`.
 */
export async function setPlatform(settings) {
    const config = await api('/api/config-editor');
    const index = config.platforms.findIndex((p) => p.platform === 'iRobotPlatform');
    const old = config.platforms[index];

    config.platforms[index] = { platform: old.platform, name: old.name, ...settings };
    await api('/api/config-editor', { method: 'POST', body: JSON.stringify(config) });
    await restartHomebridge();
}

/** The standard single-robot config (mock 1) with `settings` on top. */
export const useDefaultRobot = (settings = {}, robots = [robotConfig(ROBOTS[0])]) => setPlatform({ manualDiscovery: true, roombas: robots, ...settings });

/** Put mock `n` in a known state: docked, full battery, no error, no full bin, missions never finish by themselves. */
export async function resetMock(n) {
    await mock(n, '/clear-error');
    await mock(n, '/mission-minutes', { minutes: 0 });
    await mock(n, '/bin', { full: false });
    await mock(n, '/battery', { pct: 100 });
    await mock(n, '/command', { command: 'dock' });
}

/** Wait until the plugin is connected to a robot and follows it, by changing the battery level and watching it arrive. */
export async function waitConnected(n, name, timeoutMs = 180000) {
    let pct = 90;

    await waitFor(`${name} is connected and follows the robot`, async () => {
        pct = pct === 90 ? 91 : 90;
        await mock(n, '/battery', { pct });

        return (await value(`${name} Battery`, 'BatteryLevel')) === pct;
    }, timeoutMs);
    await mock(n, '/battery', { pct: 100 });
}

/** True when a characteristic is there. */
export async function hasCharacteristic(name, type) {
    return (await service(name))?.serviceCharacteristics.some((c) => c.type === type) ?? false;
}

/** Fail when the Homebridge log of the last `seconds` seconds shows a crash. */
export function expectNoCrash(seconds = 900) {
    const log = logSince(seconds);

    for (const bad of ['Unhandled', 'TypeError', 'uncaughtException', 'Cannot read properties', 'ReferenceError', 'is not a function', 'unhandledRejection']) {
        if (log.includes(bad)) {
            throw new Error(`The Homebridge log contains "${bad}"`);
        }
    }
    console.log('ok: no crashes in the log');
}

/**
 * Fail when Homebridge itself complains about the plugin: a value HomeKit does not accept, a deprecated API, a Node warning.
 * These do not crash anything but they show that the plugin will break on a later Homebridge (the Verified by Homebridge
 * review looks for them too).
 */
export function expectNoHomebridgeWarnings(seconds = 900) {
    const log = logSince(seconds);

    for (const bad of ['supplied illegal value', 'DeprecationWarning', 'deprecated', 'MaxListenersExceededWarning', 'generated a warning']) {
        if (log.includes(bad)) {
            throw new Error(`The Homebridge log contains "${bad}"`);
        }
    }
    console.log('ok: Homebridge has no complaints about the plugin');
}

/** Run a `docker compose` command in the repository (for example `stop mock-roomba`). */
export function compose(...args) {
    return execFileSync('docker', ['compose', ...args], { encoding: 'utf8' });
}

/** Fail when a count of log lines containing `text` is above `max` (for loops that must not run away). */
export function countInLog(text, seconds = 300) {
    return logSince(seconds).split('\n').filter((line) => line.includes(text)).length;
}

export async function homebridgeIsUp() {
    return (await api('/api/status/homebridge')).status === 'ok';
}
