import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Local } from '@karlvr/dorita980';
import { CloudLoginError, loginToIRobotCloud } from '../src/discovery/cloudLogin';
// @ts-expect-error plain ESM module without type declarations
import { startMockRoomba } from '../tools/mock-roomba/server.mjs';

type Mock = Awaited<ReturnType<typeof startMockRoomba>>;

/**
 * A `fetch` that sends every request to the mock cloud on this machine but keeps the host name in the Host header. The
 * plugin's own `loginToIRobotCloud` runs unchanged, so this checks the mock against the real client code.
 */
const fetchTo = (port: number): typeof fetch => (async (url: string, init: RequestInit = {}) => {
    const { hostname, pathname } = new URL(url);

    return new Promise<Response>((resolve, reject) => {
        const headers = { host: hostname, 'content-type': 'application/x-www-form-urlencoded' };
        const req = request({ host: '127.0.0.1', port, path: pathname, method: init.method, signal: init.signal ?? undefined, headers }, (res) => {
            const chunks: Buffer[] = [];

            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve(new Response(Buffer.concat(chunks).toString(), { status: res.statusCode })));
        });

        req.on('error', reject);
        req.end(String(init.body));
    });
}) as never;

describe('mock iRobot cloud', () => {
    let mock: Mock;
    let login: (email?: string, password?: string) => ReturnType<typeof loginToIRobotCloud>;

    beforeEach(async () => {
        mock = await startMockRoomba({ port: 0, discoveryPort: null, tickMs: 0, cloud: { port: 0, tls: false, email: 'me@example.com', password: 'cloud-pw' } });
        login = (email = 'me@example.com', password = 'cloud-pw') => loginToIRobotCloud(email, password, { fetchFn: fetchTo(mock.cloud.port), timeoutMs: 3000 });
    });

    afterEach(() => mock.close());

    it('lists the robot of the account with its local password', async () => {
        expect(await login()).toEqual([{ name: 'Mock Roomba', blid: 'MOCKBLID0001', password: 'mock-password' }]);
    });

    it('refuses a wrong password and does not repeat it in the error', async () => {
        const error = await login('me@example.com', 'wrong-pw').catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CloudLoginError);
        expect(String((error as Error).message)).not.toContain('wrong-pw');
    });

    it('lists any robots it is given, and an empty account', async () => {
        mock.cloud.setRobots([{ blid: 'A', name: 'One', password: 'p1' }, { blid: 'B', name: 'Two', password: 'p2' }]);
        expect((await login()).map((r) => r.blid)).toEqual(['A', 'B']);

        mock.cloud.setModes({ irobot1: 'no-robots', irobot2: 'no-robots' });
        expect(await login()).toEqual([]);
    });

    it.each(['bad-credentials', 'locked', 'down', 'garbage', 'missing-fields'])('Gigya mode %s makes the login fail with a readable error', async (mode) => {
        mock.cloud.setModes({ gigya: mode });
        await expect(login()).rejects.toBeInstanceOf(CloudLoginError);
    });

    it('falls back to the second iRobot server when the first is down', async () => {
        mock.cloud.setModes({ irobot1: 'down' });

        expect(await login()).toHaveLength(1);
        expect(mock.cloud.state.requests.map((r: { service: string }) => r.service)).toEqual(['gigya', 'irobot1', 'irobot2']);
    });

    it('fails when both iRobot servers are down', async () => {
        mock.cloud.setModes({ irobot1: 'garbage', irobot2: 'down' });
        await expect(login()).rejects.toBeInstanceOf(CloudLoginError);
    });

    it('gives up on a service that never answers', async () => {
        mock.cloud.setModes({ gigya: 'slow' });
        await expect(loginToIRobotCloud('me@example.com', 'cloud-pw', { fetchFn: fetchTo(mock.cloud.port), timeoutMs: 300 })).rejects.toThrow('Fatal error logging into Gigya');
    });

    it('rejects a wrong mode name', () => {
        expect(() => mock.cloud.setModes({ gigya: 'nonsense' })).toThrow('Unknown service or mode');
    });
});

describe('the robot has one local connection', () => {
    let mock: Mock;
    const clients: Local[] = [];

    const connect = () => {
        const client = new Local('MOCKBLID0001', 'mock-password', '127.0.0.1', 2, { port: mock.port, ciphers: 'AES128-SHA256' } as object);

        clients.push(client);

        return client;
    };
    const outcome = (client: Local, ms = 1500) => new Promise<string>((resolve) => {
        client.on('connect', () => resolve('connected'));
        setTimeout(() => resolve('refused'), ms);
    });

    beforeEach(async () => {
        mock = await startMockRoomba({ port: 0, discoveryPort: null, tickMs: 0 });
    });

    afterEach(async () => {
        clients.splice(0).forEach((client) => client.end());
        await mock.close();
    });

    it('refuses a second client and keeps the first', async () => {
        const first = connect();

        expect(await outcome(first)).toBe('connected');

        const second = connect();

        expect(await outcome(second)).toBe('refused');

        // The first client still gets state.
        await new Promise<void>((resolve) => { first.once('state', () => resolve()); mock.publishState(); });
    });

    it('lets a new client in once the first one has gone', async () => {
        const first = connect();

        await outcome(first);
        first.end();
        await new Promise((resolve) => setTimeout(resolve, 300));

        expect(await outcome(connect())).toBe('connected');
    });

    it('with slot "newest" the newcomer takes the connection', async () => {
        await mock.close();
        mock = await startMockRoomba({ port: 0, discoveryPort: null, tickMs: 0, slot: 'newest' });

        const first = connect();

        await outcome(first);

        const closed = new Promise<void>((resolve) => first.on('close', () => resolve()));

        expect(await outcome(connect())).toBe('connected');
        await closed;
    });

    it('an app session closes the connection and blocks new ones until it ends', async () => {
        const first = connect();

        await outcome(first);

        const closed = new Promise<void>((resolve) => first.on('close', () => resolve()));

        mock.startAppSession(60);
        await closed;

        const second = connect();

        expect(await outcome(second)).toBe('refused');
        // The second client also keeps trying; stop it so the first one is the only one that comes back.
        second.end();

        mock.endAppSession();
        // The first client reconnects by itself once the app is gone.
        await new Promise<void>((resolve) => first.on('connect', () => resolve()));
    });
});
