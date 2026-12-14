// End-to-end check against the running Docker stack (`npm run docker:up`).
// Homebridge talks to the mock Roomba through the real plugin; this script drives it through the Homebridge UI API,
// the same way the Home app would drive it through HomeKit.

const BASE = process.env.HOMEBRIDGE_URL ?? 'http://localhost:8581';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function api(path, options) {
    token ??= await login();

    const response = await fetch(`${BASE}${path}`, { headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, ...options });

    if (!response.ok) {
        throw new Error(`${options?.method ?? 'GET'} ${path} failed with ${response.status}`);
    }
    return response.json();
}

async function waitFor(description, probe, timeoutMs = 120000) {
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
        await sleep(2000);
    }
    throw new Error(`Timed out waiting for: ${description}${last ? ` (${last.message})` : ''}`);
}

const findVacuum = async () => (await api('/api/accessories')).find((a) => a.type === 'Fan' || a.type === 'Fanv2');
const activeValue = (accessory) => accessory.serviceCharacteristics.find((c) => c.type === 'Active')?.value;

async function setActive(accessory, value) {
    await api(`/api/accessories/${accessory.uniqueId}`, { method: 'PUT', body: JSON.stringify({ characteristicType: 'Active', value }) });
}

const vacuum = await waitFor('the Roomba shows up as a HomeKit accessory', findVacuum);

await waitFor('the robot reports it is not cleaning', async () => activeValue(await findVacuum()) === 0);

await setActive(vacuum, 1);
await waitFor('the robot starts cleaning after Active=1', async () => activeValue(await findVacuum()) === 1);

await setActive(vacuum, 0);
await waitFor('the robot stops after Active=0', async () => activeValue(await findVacuum()) === 0);

console.log('End-to-end check passed');
