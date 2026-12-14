import { describe, expect, it } from 'vitest';
import { getBinSensors } from '../../src/accessory/binSensors';
import { toHomeKitState } from '../../src/accessory/homekitState';
import { resolveConfig } from '../../src/config';
import { robotState } from '../helpers/accessoryHarness';

const settings = (config: object = {}) => resolveConfig({ name: 'iRobot', ...config });

describe('robot state to HomeKit state', () => {
    it('shows a cleaning robot as active and blowing air', () => {
        const state = toHomeKitState(robotState({ cycle: 'clean', phase: 'run' }), settings(), false);

        expect(state).toMatchObject({ isCleaning: true, fanState: 'blowing', isStuck: false });
    });

    it('shows a docked robot as inactive, and an idle one as idle when eveStatus says so', () => {
        expect(toHomeKitState(robotState(), settings(), false).fanState).toBe('inactive');
        expect(toHomeKitState(robotState(), settings({ eveStatus: false }), false).fanState).toBe('idle');
    });

    it('detects a stuck robot', () => {
        expect(toHomeKitState(robotState({ phase: 'stuck' }), settings(), false).isStuck).toBe(true);
    });

    it('keeps the last bin state when the robot has no bin sensor (like the M6)', () => {
        expect(toHomeKitState(robotState(), settings(), true).isBinFull).toBe(true);
        expect(toHomeKitState(robotState({ bin: { full: false } }), settings(), true).isBinFull).toBe(false);
        expect(toHomeKitState(robotState({ bin: { full: true } }), settings(), false).isBinFull).toBe(true);
    });

    describe('battery', () => {
        const battery = (config: object, phase: string, batPct: number) => toHomeKitState(robotState({ phase, batPct }), settings(config), false).battery;

        it('clamps a level outside 0 to 100, and keeps the last level when the robot sends no usable number', () => {
            const level = (batPct: unknown, was = 42) => toHomeKitState(robotState({ batPct: batPct as number }), settings(), false, was).battery.level;

            expect(level(5000)).toBe(100);
            expect(level(-3)).toBe(0);
            expect(level(54.6)).toBe(55);
            for (const unusable of [undefined, null, 'abc', Number.NaN, Infinity]) {
                expect(level(unusable)).toBe(42);
            }
        });

        it('warns about a low battery only while the robot is not charging', () => {
            expect(battery({}, 'run', 15).isLow).toBe(true);
            expect(battery({}, 'charge', 15).isLow).toBe(false);
            expect(battery({}, 'run', 80).isLow).toBe(false);
            expect(battery({}, 'charge', 15).isCharging).toBe(true);
        });

        it('uses the lowBattery setting, and accepts 0 as "never warn"', () => {
            expect(battery({ lowBattery: 50 }, 'run', 40).isLow).toBe(true);
            expect(battery({ lowBattery: 0 }, 'run', 1).isLow).toBe(false);
        });
    });
});

describe('bin sensors', () => {
    const sensors = (supportsRooms: boolean, config: object) => getBinSensors(supportsRooms, settings(config));

    it('falls back to the schema defaults when the settings are missing', () => {
        expect(sensors(false, {})).toEqual(['filter', 'contact']);
        expect(sensors(true, {})).toEqual([]);
    });

    it('follows the settings', () => {
        expect(sensors(false, { bin: 'motion' })).toEqual(['motion']);
        expect(sensors(false, { bin: 'none' })).toEqual([]);
        expect(sensors(true, { ignoreMultiRoomBin: false, bin: 'contact:motion' })).toEqual(['contact', 'motion']);
    });
});
