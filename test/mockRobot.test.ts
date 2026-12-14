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
