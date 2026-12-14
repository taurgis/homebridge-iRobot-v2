import { describe, expect, it } from 'vitest';
import { isEveInactive, isRobotActive } from '../../src/accessory/activeStatus';

describe('active state', () => {
    it('counts any cleaning cycle as active with the default setting', () => {
        expect(isRobotActive('auto', { cycle: 'clean', phase: 'run' })).toBe(true);
        expect(isRobotActive('auto', { cycle: 'quick', phase: 'run' })).toBe(true);
        expect(isRobotActive('auto', { cycle: 'none', phase: 'charge' })).toBe(false);
        expect(isEveInactive('auto', { cycle: 'none', phase: 'charge' })).toBe(true);
    });

    it('honours an explicit status setting', () => {
        expect(isRobotActive('phase:run', { cycle: 'clean', phase: 'hmUsrDock' })).toBe(false);
        expect(isRobotActive('inverted:phase:charge', { cycle: 'none', phase: 'run' })).toBe(true);
        expect(isRobotActive(true, { cycle: 'none', phase: 'charge' })).toBe(true);
    });

    it('accepts true and false as text, which is what the settings form writes', () => {
        expect(isRobotActive('true', { cycle: 'none', phase: 'charge' })).toBe(true);
        expect(isRobotActive('false', { cycle: 'clean', phase: 'run' })).toBe(false);
        expect(isEveInactive('false', { cycle: 'none', phase: 'charge' })).toBe(false);
    });
});
