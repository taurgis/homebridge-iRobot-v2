import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Logger, PlatformConfig } from 'homebridge';

const spawnSync = vi.hoisted(() => vi.fn());

vi.mock('child_process', () => ({ spawnSync }));

import { getRoombas } from '../src/getRoombas';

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
    ])('resolves model and multi-room for sku %s', (sku, model, multiRoom) => {
        spawnSync.mockReturnValue(ipResponse(sku));
        const config = { manualDiscovery: true, roombas: [{ ...robot }] } as unknown as PlatformConfig;

        const [result] = getRoombas('', '', log, config);

        expect(result.ip).toBe('10.0.0.5');
        expect(result.model).toBe(model);
        expect(result.multiRoom).toBe(multiRoom);
    });

    it('skips robots with missing credentials', () => {
        const config = { manualDiscovery: true, roombas: [{ name: 'Roomba', autoConfig: true }] } as unknown as PlatformConfig;

        expect(getRoombas('', '', log, config)).toEqual([]);
        expect(spawnSync).not.toHaveBeenCalled();
    });

    it('drops unreachable robots', () => {
        spawnSync.mockReturnValue({ stdout: Buffer.from('not json') });
        const config = { manualDiscovery: true, roombas: [{ ...robot }] } as unknown as PlatformConfig;

        expect(getRoombas('', '', log, config)).toEqual([]);
        expect(log.warn).toHaveBeenCalled();
    });

    it('uses the address and model from the config when autoConfig is off', () => {
        const manual = { name: 'Roomba', blid: 'abc', password: 'pw', autoConfig: false, ip: '10.0.0.9', model: 'i7', multiRoom: true };
        const config = { manualDiscovery: true, roombas: [manual] } as unknown as PlatformConfig;

        const [result] = getRoombas('', '', log, config);

        expect(spawnSync).not.toHaveBeenCalled();
        expect(result.ip).toBe('10.0.0.9');
        expect(result.multiRoom).toBe(true);
    });

    it('still looks the robot up when autoConfig is off but the address is missing', () => {
        spawnSync.mockReturnValue(ipResponse('i715020'));
        const config = { manualDiscovery: true, roombas: [{ ...robot, autoConfig: false }] } as unknown as PlatformConfig;

        const [result] = getRoombas('', '', log, config);

        expect(spawnSync).toHaveBeenCalled();
        expect(result.ip).toBe('10.0.0.5');
    });

    it('does not log the robot passwords from the cloud login', () => {
        spawnSync
            .mockReturnValueOnce({ stdout: Buffer.from(JSON.stringify([{ name: 'Roomba', blid: 'abc', password: 'secret-pw', autoConfig: true }])) })
            .mockReturnValue(ipResponse('i715020'));
        const config = {} as unknown as PlatformConfig;

        getRoombas('me', 'pw', log, config);

        const logged = JSON.stringify([
            ...(log.debug as ReturnType<typeof vi.fn>).mock.calls,
            ...(log.info as ReturnType<typeof vi.fn>).mock.calls,
            ...(log.error as ReturnType<typeof vi.fn>).mock.calls,
        ]);

        expect(logged).not.toContain('secret-pw');
    });

    it('shows the login script error output instead of an empty message', () => {
        spawnSync.mockReturnValue({ stdout: Buffer.from(''), stderr: Buffer.from('Authentication error. Check your credentials.') });

        expect(getRoombas('me', 'pw', log, {} as unknown as PlatformConfig)).toEqual([]);
        expect((log.error as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')).toContain('Authentication error');
    });

    it('survives a script that could not start or was stopped', () => {
        spawnSync.mockReturnValue({ stdout: null, stderr: null, error: new Error('ETIMEDOUT') });

        expect(getRoombas('me', 'pw', log, {} as unknown as PlatformConfig)).toEqual([]);
        expect(log.error).toHaveBeenCalled();
    });

    it('runs the scripts with the Node that runs Homebridge and gives them a time limit', () => {
        spawnSync.mockReturnValue(ipResponse('i715020'));
        getRoombas('', '', log, { manualDiscovery: true, roombas: [{ ...robot }] } as unknown as PlatformConfig);

        const [command, args, options] = spawnSync.mock.calls[0];

        expect(command).toBe(process.execPath);
        expect(args[0]).toMatch(/getRoombaIP\.js$/);
        expect(options.timeout).toBeGreaterThan(25_000);
    });
});
