import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Logger, PlatformConfig } from 'homebridge';

// `spawnSync` is the name of the mock for historical reasons; it now stands in for `execFile`, which calls back asynchronously.
const spawnSync = vi.hoisted(() => vi.fn());
const stdinEnd = vi.hoisted(() => vi.fn());

vi.mock('child_process', () => ({
    execFile: (command: string, args: string[], options: object, callback: (error: Error | null, stdout: Buffer | null, stderr: Buffer | null) => void) => {
        const result = spawnSync(command, args, options) ?? {};

        setImmediate(() => callback(result.error ?? null, result.stdout ?? null, result.stderr ?? null));

        return { stdin: { on: vi.fn(), end: stdinEnd } };
    },
}));

import { getModel, getMultiRoom, getRoombas } from '../src/getRoombas';
import { resolveConfig } from '../src/config';

const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
} as unknown as Logger;

const robot = { name: 'Roomba', blid: 'abc', password: 'pw', autoConfig: true };

function ipResponse(sku: string) {
    return { stdout: Buffer.from(JSON.stringify({ ip: '10.0.0.5', sku })) };
}

describe('getRoombas', () => {
    beforeEach(() => vi.clearAllMocks());

    it.each([
        ['j755020', 'j7', true],
        ['i715020', 'i7', true],
        ['i215020', 'i2', false],
        ['s955020', 's9', true],
        ['R980040', '980', false],
    ])('resolves model and multi-room for sku %s', async (sku, model, multiRoom) => {
        spawnSync.mockReturnValue(ipResponse(sku));
        const config = { name: 'iRobot', manualDiscovery: true, roombas: [{ ...robot }] } as never;

        const [result] = await getRoombas(resolveConfig(config), log);

        expect(result.ip).toBe('10.0.0.5');
        expect(result.model).toBe(model);
        expect(result.multiRoom).toBe(multiRoom);
    });

    it('skips robots with missing credentials', async () => {
        const config = { name: 'iRobot', manualDiscovery: true, roombas: [{ name: 'Roomba', autoConfig: true }] } as never;

        expect(await getRoombas(resolveConfig(config), log)).toEqual([]);
        expect(spawnSync).not.toHaveBeenCalled();
    });

    it('drops unreachable robots', async () => {
        spawnSync.mockReturnValue({ stdout: Buffer.from('not json') });
        const config = { name: 'iRobot', manualDiscovery: true, roombas: [{ ...robot }] } as never;

        expect(await getRoombas(resolveConfig(config), log)).toEqual([]);
        expect(log.warn).toHaveBeenCalled();
    });

    it('uses the address and model from the config when autoConfig is off', async () => {
        const manual = { name: 'Roomba', blid: 'abc', password: 'pw', autoConfig: false, ip: '10.0.0.9', model: 'i7', multiRoom: true };
        const config = { manualDiscovery: true, roombas: [manual] } as unknown as PlatformConfig;

        const [result] = await getRoombas(resolveConfig(config), log);

        expect(spawnSync).not.toHaveBeenCalled();
        expect(result.ip).toBe('10.0.0.9');
        expect(result.multiRoom).toBe(true);
    });

    it('still looks the robot up when autoConfig is off but the address is missing', async () => {
        spawnSync.mockReturnValue(ipResponse('i715020'));
        const config = { manualDiscovery: true, roombas: [{ ...robot, autoConfig: false }] } as unknown as PlatformConfig;

        const [result] = await getRoombas(resolveConfig(config), log);

        expect(spawnSync).toHaveBeenCalled();
        expect(result.ip).toBe('10.0.0.5');
    });

    it('does not log the robot passwords from the cloud login', async () => {
        spawnSync
            .mockReturnValueOnce({ stdout: Buffer.from(JSON.stringify([{ name: 'Roomba', blid: 'abc', password: 'secret-pw', autoConfig: true }])) })
            .mockReturnValue(ipResponse('i715020'));
        const config = { name: 'iRobot' } as never;

        await getRoombas(resolveConfig({ name: 'iRobot', email: 'me', password: 'pw' }), log);

        const logged = JSON.stringify([
            ...(log.debug as ReturnType<typeof vi.fn>).mock.calls,
            ...(log.info as ReturnType<typeof vi.fn>).mock.calls,
            ...(log.error as ReturnType<typeof vi.fn>).mock.calls,
        ]);

        expect(logged).not.toContain('secret-pw');
    });

    it('sends the iRobot e-mail and password on stdin, never as command line arguments', async () => {
        spawnSync.mockReturnValue({ stdout: Buffer.from('[]') });

        await getRoombas(resolveConfig({ name: 'iRobot', email: 'me@example.com', password: 'cloud-pw' }), log);

        const [, args] = spawnSync.mock.calls[0];

        expect(JSON.stringify(args)).not.toContain('cloud-pw');
        expect(JSON.stringify(args)).not.toContain('me@example.com');
        expect(JSON.parse(stdinEnd.mock.calls[0][0])).toEqual({ email: 'me@example.com', password: 'cloud-pw' });
    });

    it('shows the login script error output instead of an empty message', async () => {
        spawnSync.mockReturnValue({ stdout: Buffer.from(''), stderr: Buffer.from('Authentication error. Check your credentials.') });

        expect(await getRoombas(resolveConfig({ name: 'iRobot', email: 'me', password: 'pw' }), log)).toEqual([]);
        expect((log.error as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')).toContain('Authentication error');
    });

    it('survives a script that could not start or was stopped', async () => {
        spawnSync.mockReturnValue({ stdout: null, stderr: null, error: new Error('ETIMEDOUT') });

        expect(await getRoombas(resolveConfig({ name: 'iRobot', email: 'me', password: 'pw' }), log)).toEqual([]);
        expect(log.error).toHaveBeenCalled();
    });

    it('runs the scripts with the Node that runs Homebridge and gives them a time limit', async () => {
        spawnSync.mockReturnValue(ipResponse('i715020'));
        await getRoombas(resolveConfig({ name: 'iRobot', manualDiscovery: true, roombas: [{ ...robot }] } as never), log);

        const [command, args, options] = spawnSync.mock.calls[0];

        expect(command).toBe(process.execPath);
        expect(args[0]).toMatch(/getRoombaIP\.js$/);
        expect(options.timeout).toBeGreaterThan(25_000);
    });

    it('looks up all robots at the same time and keeps their order', async () => {
        spawnSync.mockReturnValue(ipResponse('i715020'));
        const config = { manualDiscovery: true, roombas: [{ ...robot, name: 'A', blid: 'a' }, { ...robot, name: 'B', blid: 'b' }] } as unknown as PlatformConfig;

        const pending = getRoombas(resolveConfig(config), log);

        // Both scripts are already started while neither has answered yet.
        expect(spawnSync).toHaveBeenCalledTimes(2);
        expect((await pending).map(r => r.name)).toEqual(['A', 'B']);
    });

    it('treats a login answer that is not a list as a failed login', async () => {
        spawnSync.mockReturnValue({ stdout: Buffer.from('null') });

        expect(await getRoombas(resolveConfig({ name: 'iRobot', email: 'me', password: 'pw' }), log)).toEqual([]);
        expect(log.error).toHaveBeenCalled();
    });
});

describe('model detection', () => {
    it('uses the capabilities the robot reports before the model number', () => {
        expect(getMultiRoom('c9', { maps: 1 })).toBe(true);
        expect(getMultiRoom('i7', { maps: 0 })).toBe(false);
        expect(getMultiRoom('i7', { pose: 1 })).toBe(true); // no `maps` key: fall back to the model number
        expect(getMultiRoom('980')).toBe(false);
    });

    it('keeps the model name of newer series', () => {
        expect(getModel('c955020')).toBe('c9');
        expect(getModel('m613020')).toBe('m6');
        expect(getModel('R690020')).toBe('690');
    });
});
