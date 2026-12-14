import { describe, expect, it } from 'vitest';
import { getPowerKind, getPowerSpeed, speedToCarpetMode, speedToWetness } from '../src/cleaningPower';

describe('cleaning power', () => {
    it('finds the setting a robot has', () => {
        expect(getPowerKind({ cap: { carpetBoost: 1 }, carpetBoost: true, vacHigh: false })).toBe('carpetBoost');
        expect(getPowerKind({ padWetness: { disposable: 2, reusable: 2 } })).toBe('wetness');
        expect(getPowerKind({ cap: {} })).toBeUndefined();
        // 600 series: no carpet boost capability
        expect(getPowerKind({ cap: { carpetBoost: 0 }, vacHigh: false })).toBeUndefined();
    });

    it('maps carpet boost preferences to the slider and back', () => {
        const state = (carpetBoost: boolean, vacHigh: boolean) => ({ cap: { carpetBoost: 1 }, carpetBoost, vacHigh });

        expect(getPowerSpeed(state(false, false))).toBe(33);
        expect(getPowerSpeed(state(true, false))).toBe(66);
        expect(getPowerSpeed(state(false, true))).toBe(100);
        expect([1, 33, 34, 66, 67, 100].map(speedToCarpetMode)).toEqual(['eco', 'eco', 'auto', 'auto', 'performance', 'performance']);
    });

    it('maps pad wetness to the slider and back', () => {
        expect(getPowerSpeed({ padWetness: { disposable: 1 } })).toBe(33);
        expect(getPowerSpeed({ padWetness: { disposable: 3 } })).toBe(100);
        expect(getPowerSpeed({ padWetness: { disposable: 9 } })).toBe(100);
        expect(speedToWetness(50)).toEqual({ disposable: 2, reusable: 2 });
    });

    it('returns nothing for a robot without a setting', () => {
        expect(getPowerSpeed({})).toBeUndefined();
    });
});
