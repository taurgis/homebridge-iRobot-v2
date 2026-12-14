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

/** Find one HomeKit service by its name, for example `Roomba j7` or `Roomba j7's Battery`. */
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

/** Call the control API of mock `n`. `GET /status` returns the robot state, every other route is a POST. */
export async function mock(n, path, body) {
    const response = await fetch(`${controlUrl(n)}${path}`, {
        method: path === '/status' ? 'GET' : 'POST',
        body: path === '/status' ? undefined : JSON.stringify(body ?? {}),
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
