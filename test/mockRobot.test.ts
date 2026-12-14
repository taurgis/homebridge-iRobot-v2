import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM module without type declarations
import { MockRobot } from '../tools/mock-roomba/robot.mjs';

describe('MockRobot', () => {
    it('drains the battery while cleaning and returns to the dock when low', () => {
        const robot = new MockRobot({ batPct: 20 });

        robot.command({ command: 'start' });
        robot.tick(10);

        expect(robot.state.cleanMissionStatus.phase).toBe('hmUsrDock');
        robot.tick(1);
        expect(robot.state.cleanMissionStatus.phase).toBe('charge');
    });

    it('charges while docked', () => {
        const robot = new MockRobot({ batPct: 50 });

        robot.tick(5);
        expect(robot.state.batPct).toBe(60);
    });

    it('does not resume while stuck', () => {
        const robot = new MockRobot();

        robot.getStuck();
        robot.command({ command: 'resume' });
        expect(robot.state.cleanMissionStatus.phase).toBe('stuck');
    });

    it('ignores unknown commands', () => {
        expect(new MockRobot().command({ command: 'explode' })).toBe(false);
    });
});

describe('MockRobot models and errors', () => {
    it('reports the cycle the plugin treats as active per model family', () => {
        const i7 = new MockRobot({ model: 'i7' });
        const roomba980 = new MockRobot({ model: '980' });

        i7.command({ command: 'start' });
        roomba980.command({ command: 'start' });
        expect(i7.state.cleanMissionStatus.cycle).toBe('clean');
        expect(roomba980.state.cleanMissionStatus.cycle).toBe('quick');
    });

    it('only exposes the fields a model really has', () => {
        const braava = new MockRobot({ model: 'm6' }).state;
        const old = new MockRobot({ model: '690' }).state;
        const j7 = new MockRobot({ model: 'j7' }).state;

        expect(braava.bin).toBeUndefined();
        expect(braava.detectedPad).toBeDefined();
        expect(braava.tankLvl).toBe(100);
        expect(old.pmaps).toBeUndefined();
        expect(old.carpetBoost).toBeUndefined();
        expect(old.cap.pose).toBeUndefined();
        expect(j7.pmaps).toHaveLength(1);
        expect(j7.cap.carpetBoost).toBe(1);
    });

    it('rejects an unknown model', () => {
        expect(() => new MockRobot({ model: 'nope' })).toThrow(/Unknown mock model/);
    });

    it('refuses a room mission with a stale map version with error 32 (issue #39)', () => {
        const robot = new MockRobot({ model: 'i7' });
        const regions = [{ region_id: '1', type: 'rid' }];

        // A whole-home clean creates a new map version...
        robot.command({ command: 'start' });
        robot.command({ command: 'pause' });
        robot.command({ command: 'dock' });
        expect(robot.mapVersion).toBe('v2');

        // ...so a mission with the version the plugin cached earlier fails.
        robot.tick(1);
        robot.command({ command: 'start', pmap_id: 'MOCKPMAP0001', user_pmapv_id: 'v1', regions });
        expect(robot.state.cleanMissionStatus.error).toBe(32);
        expect(robot.state.cleanMissionStatus.phase).not.toBe('run');

        // The current version is accepted.
        robot.command({ command: 'start', pmap_id: 'MOCKPMAP0001', user_pmapv_id: 'v2', regions });
        expect(robot.state.cleanMissionStatus.error).toBe(0);
        expect(robot.state.cleanMissionStatus.phase).toBe('run');
        expect(robot.state.lastCommand.user_pmapv_id).toBe('v2');
    });

    it('finishes a mission, empties the bin on a Clean Base and goes back to charging', () => {
        const robot = new MockRobot({ model: 'j7', missionMinutes: 3, binFull: true });

        robot.command({ command: 'start' });
        robot.tick(3);
        expect(robot.state.cleanMissionStatus.phase).toBe('hmPostMsn');
        robot.tick(1);
        expect(robot.state.cleanMissionStatus.phase).toBe('evac');
        expect(robot.state.bin.full).toBe(false);
        robot.tick(1);
        expect(robot.state.cleanMissionStatus).toMatchObject({ phase: 'charge', cycle: 'none' });
    });

    it('can report a physical error and recover', () => {
        const robot = new MockRobot();

        robot.command({ command: 'start' });
        robot.setError(2);
        expect(robot.state.cleanMissionStatus).toMatchObject({ phase: 'stuck', error: 2 });
        expect(robot.lastErrorText).toBe('Main brushes stuck');
        robot.clearError();
        expect(robot.state.cleanMissionStatus.error).toBe(0);
    });

    it('only accepts preferences the model has', () => {
        const robot = new MockRobot({ model: '690' });

        robot.delta({ vacHigh: true, twoPass: true });
        expect(robot.state.vacHigh).toBeUndefined();
        expect(robot.state.twoPass).toBe(true);
    });
});
