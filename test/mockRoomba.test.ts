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
