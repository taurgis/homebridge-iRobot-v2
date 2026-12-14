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
});
