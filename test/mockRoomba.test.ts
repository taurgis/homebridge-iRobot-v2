import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Local } from '@karlvr/dorita980';
// @ts-expect-error plain ESM module without type declarations
import { startMockRoomba } from '../tools/mock-roomba/server.mjs';

type Mock = Awaited<ReturnType<typeof startMockRoomba>>;

// Talk to the mock with the exact client library the plugin uses.
describe('mock Roomba with dorita980', () => {
    let mock: Mock;
    let client: Local;

    beforeEach(async () => {
        mock = await startMockRoomba({ port: 0, discoveryPort: null, tickMs: 0 });
        client = new Local('MOCKBLID0001', 'mock-password', '127.0.0.1', 2, { port: mock.port, ciphers: 'AES128-SHA256' } as object);
    });

    afterEach(async () => {
        client.end();
        await mock.close();
    });

    const nextState = (predicate: (s) => boolean) => new Promise<{ cleanMissionStatus: { phase: string }, batPct: number }>((resolve) => {
        client.on('state', (s) => {
            if (predicate(s)) {
                resolve(s as never);
            }
        });
    });

    it('reports the docked state after connecting', async () => {
        const state = await nextState((s) => s.cleanMissionStatus);

        expect(state.cleanMissionStatus.phase).toBe('charge');
        expect(state.batPct).toBe(100);
    });

    it('starts cleaning, pauses and docks again', async () => {
        await client.start();
        expect((await nextState((s) => s.cleanMissionStatus.phase === 'run')).cleanMissionStatus.phase).toBe('run');

        await client.pause();
        await nextState((s) => s.cleanMissionStatus.phase === 'stop');

        await client.dock();
        await nextState((s) => s.cleanMissionStatus.phase === 'hmUsrDock');
    });

    it('rejects wrong credentials', async () => {
        const bad = new Local('MOCKBLID0001', 'wrong', '127.0.0.1', 2, { port: mock.port, ciphers: 'AES128-SHA256' } as object);
        const result = await new Promise((resolve) => {
            bad.on('connect', () => resolve('connected'));
            bad.on('close', () => resolve('closed'));
            setTimeout(() => resolve('timeout'), 1500);
        });

        bad.end();
        expect(result).not.toBe('connected');
    });
});

describe('mock Roomba preferences over MQTT', () => {
    const connect = async (model: string) => {
        const mock = await startMockRoomba({ port: 0, discoveryPort: null, tickMs: 0, model });
        const client = new Local('MOCKBLID0001', 'mock-password', '127.0.0.1', 2, { port: mock.port, ciphers: 'AES128-SHA256' } as object);

        return { mock, client };
    };
    const next = (client: Local, predicate: (s) => boolean) => new Promise<Record<string, unknown>>((resolve) => {
        client.on('state', (s) => predicate(s) && resolve(s as never));
    });

    it('changes carpet boost like the plugin does', async () => {
        const { mock, client } = await connect('980');

        await client.setCarpetBoostPerformance();
        const state = await next(client, (s) => s.vacHigh === true);

        expect(state.carpetBoost).toBe(false);
        await client.setCarpetBoostEco();
        expect((await next(client, (s) => s.vacHigh === false && s.carpetBoost === false)).vacHigh).toBe(false);
        client.end();
        await mock.close();
    });

    it('changes the pad wetness of a Braava', async () => {
        const { mock, client } = await connect('m6');

        await (client.setPreferences as unknown as (a: object) => Promise<unknown>)({ padWetness: { disposable: 3, reusable: 3 } });
        const state = await next(client, (s) => (s.padWetness as { disposable: number })?.disposable === 3);

        expect(state.padWetness).toEqual({ disposable: 3, reusable: 3 });
        client.end();
        await mock.close();
    });
});

// The control API lets a test (or `curl`) poke the robot while a client is connected to it.
describe('mock Roomba control API', () => {
    let mock: Mock;
    let client: Local;

    const control = (path: string, body?: object) => fetch(`http://127.0.0.1:${mock.controlPort}${path}`, {
        method: path === '/status' ? 'GET' : 'POST',
        body: path === '/status' ? undefined : JSON.stringify(body ?? {}),
    });
    const nextState = (predicate: (s) => boolean) => new Promise<{ cleanMissionStatus: { phase: string, error: number }, batPct: number }>((resolve) => {
        client.on('state', (s) => predicate(s) && resolve(s as never));
    });

    beforeEach(async () => {
        mock = await startMockRoomba({ port: 0, discoveryPort: null, tickMs: 0, controlPort: 0 });
        client = new Local('MOCKBLID0001', 'mock-password', '127.0.0.1', 2, { port: mock.port, ciphers: 'AES128-SHA256' } as object);
    });

    afterEach(async () => {
        client.end();
        await mock.close();
    });

    it('reports its state and refuses unknown routes and broken bodies', async () => {
        expect((await (await control('/status')).json()).model).toBe('i7');
        expect((await control('/nope')).status).toBe(404);
        expect((await fetch(`http://127.0.0.1:${mock.controlPort}/error`, { method: 'POST', body: '{broken' })).status).toBe(400);
    });

    it('injects an error that the connected client sees, and clears it again', async () => {
        await nextState((s) => s.cleanMissionStatus);
        const stuck = nextState((s) => s.cleanMissionStatus.phase === 'stuck');

        await control('/stuck', { code: 5 });
        expect((await stuck).cleanMissionStatus.error).toBe(5);

        const free = nextState((s) => s.cleanMissionStatus.error === 0);

        await control('/clear-error');
        await free;
    });

    it('sets the battery and the bin', async () => {
        await nextState((s) => s.cleanMissionStatus);
        const low = nextState((s) => s.batPct === 7);

        await control('/battery', { pct: 7 });
        await low;
        expect((await (await control('/status')).json()).state.batPct).toBe(7);
    });

    it('drops the client, which then reconnects by itself', async () => {
        await nextState((s) => s.cleanMissionStatus);
        const closed = new Promise((resolve) => client.once('close', resolve));
        const back = new Promise((resolve) => client.once('connect', resolve));

        await control('/drop');
        await closed;
        await back;
    });

    it('refuses new connections while offline and accepts them again afterwards', async () => {
        client.end();
        await control('/offline', { seconds: 1 });

        const refused = new Local('MOCKBLID0001', 'mock-password', '127.0.0.1', 2, { port: mock.port, ciphers: 'AES128-SHA256' } as object);
        const result = await new Promise((resolve) => {
            refused.on('connect', () => resolve('connected'));
            refused.on('error', (error) => resolve(String(error)));
            setTimeout(() => resolve('timeout'), 1500);
        });

        refused.end();
        expect(result).toContain('Connection refused');

        await new Promise((resolve) => setTimeout(resolve, 1100));
        client = new Local('MOCKBLID0001', 'mock-password', '127.0.0.1', 2, { port: mock.port, ciphers: 'AES128-SHA256' } as object);
        expect((await nextState((s) => s.cleanMissionStatus)).cleanMissionStatus.phase).toBe('charge');
    });

    it('lets the client survive a state message that is not JSON', async () => {
        await nextState((s) => s.cleanMissionStatus);
        client.on('error', () => undefined);
        await control('/raw', { payload: 'not json' });

        const next = nextState((s) => s.batPct === 50);

        await control('/battery', { pct: 50 });
        await next;
    });
});
