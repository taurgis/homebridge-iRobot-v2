import { describe, expect, it, vi } from 'vitest';
import { resolveConfig } from '../src/config';
import { describeError, ERROR_SMART_MAP } from '../src/errors';
import { getModel, getMultiRoom } from '../src/getRoombas';
import { iRobotPlatformAccessory } from '../src/platformAccessory';

type Internals = {
    matchesStatus: unknown;
    getHomekitActive(status: object): boolean;
    getEveInactive(status: object): boolean;
    logRobotError(code?: number): void;
    refreshMapVersions(pmaps?: Record<string, string>[]): void;
};

function accessoryWith(config: object, maps?: object[]) {
    const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
    const proto = iRobotPlatformAccessory.prototype as unknown as Internals;
    const self = {
        matchesStatus: proto.matchesStatus,
        platform: { config: resolveConfig({ name: 'iRobot', ...config }), log },
        device: { name: 'Roomba' },
        accessory: { context: { maps } },
        lastError: 0,
    };
    return {
        log,
        maps,
        active: (status: object) => proto.getHomekitActive.call(self, status),
        eveInactive: (status: object) => proto.getEveInactive.call(self, status),
        logError: (code?: number) => proto.logRobotError.call(self, code),
        refresh: (pmaps?: Record<string, string>[]) => proto.refreshMapVersions.call(self, pmaps),
    };
}

describe('error table', () => {
    it('describes known and unknown codes', () => {
        expect(describeError(ERROR_SMART_MAP)).toBe('Smart map problem');
        expect(describeError(36)).toBe('Bin full');
        expect(describeError(99999)).toBe('Unknown error 99999');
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

describe('active state', () => {
    it('counts any cleaning cycle as active by default', () => {
        const accessory = accessoryWith({});

        expect(accessory.active({ cycle: 'clean', phase: 'run' })).toBe(true);
        expect(accessory.active({ cycle: 'quick', phase: 'run' })).toBe(true);
        expect(accessory.active({ cycle: 'none', phase: 'charge' })).toBe(false);
        expect(accessory.eveInactive({ cycle: 'none', phase: 'charge' })).toBe(true);
    });

    it('honours an explicit status setting', () => {
        expect(accessoryWith({ status: 'phase:run' }).active({ cycle: 'clean', phase: 'hmUsrDock' })).toBe(false);
        expect(accessoryWith({ status: 'inverted:phase:charge' }).active({ cycle: 'none', phase: 'run' })).toBe(true);
        expect(accessoryWith({ status: true }).active({ cycle: 'none', phase: 'charge' })).toBe(true);
    });

    it('accepts true and false as text, which is what the settings form writes', () => {
        expect(accessoryWith({ status: 'true' }).active({ cycle: 'none', phase: 'charge' })).toBe(true);
        expect(accessoryWith({ status: 'false' }).active({ cycle: 'clean', phase: 'run' })).toBe(false);
        expect(accessoryWith({ eveStatus: 'false' }).eveInactive({ cycle: 'none', phase: 'charge' })).toBe(false);
    });
});

describe('error logging', () => {
    it('logs an error once and the recovery', () => {
        const accessory = accessoryWith({});

        accessory.logError(2);
        accessory.logError(2);
        expect(accessory.log.warn).toHaveBeenCalledTimes(1);
        expect(accessory.log.warn.mock.calls[0].join(' ')).toContain('Main brushes stuck');
        accessory.logError(0);
        expect(accessory.log.info).toHaveBeenCalledTimes(1);
    });
});

describe('map versions (issue #39)', () => {
    it('refreshes a stale user_pmapv_id from the robot state', () => {
        const accessory = accessoryWith({}, [{ pmap_id: 'A', user_pmapv_id: 'v1', regions: [] }]);

        accessory.refresh([{ A: 'v2' }, { UNKNOWN: 'v9' }]);
        expect(accessory.maps).toEqual([{ pmap_id: 'A', user_pmapv_id: 'v2', regions: [] }]);
    });

    it('ignores robots without maps', () => {
        expect(() => accessoryWith({}, undefined).refresh([{ A: 'v2' }])).not.toThrow();
        expect(() => accessoryWith({}, []).refresh(undefined)).not.toThrow();
    });
});
