import type { ResolvedConfig } from '../config';
import type { RobotState } from '../types/robotState';
import { isEveInactive, isRobotActive } from './activeStatus';

/** What a fan shows as its current state. The accessory turns it into the HomeKit value. */
export type FanState = 'inactive' | 'idle' | 'blowing';

/** The robot state as HomeKit shows it. Plain values, no Homebridge types, so it is easy to test. */
export interface HomeKitState {
    isCleaning: boolean;
    fanState: FanState;
    isBinFull: boolean;
    isStuck: boolean;
    battery: { level: number, isLow: boolean, isCharging: boolean };
}

/** The settings that decide how a robot state is shown. */
export type HomeKitStateSettings = Pick<ResolvedConfig, 'status' | 'eveStatus' | 'lowBattery'>;

/**
 * Translate what the robot reports into what HomeKit shows.
 *
 * @param robotState - The `state` event of the robot
 * @param settings - The resolved settings (`status`, `eveStatus`, `lowBattery`)
 * @param wasBinFull - The last known bin state. Some models (like the M6) have no bin sensor, and then the last one stays.
 */
export function toHomeKitState(robotState: RobotState, settings: HomeKitStateSettings, wasBinFull: boolean): HomeKitState {
    const mission = robotState.cleanMissionStatus;
    const isCleaning = isRobotActive(settings.status, mission);
    const isCharging = mission.phase === 'charge';

    return {
        isCleaning,
        fanState: isCleaning ? 'blowing' : isEveInactive(settings.eveStatus, mission) ? 'inactive' : 'idle',
        isBinFull: robotState.bin ? !!robotState.bin.full : wasBinFull,
        isStuck: mission.phase === 'stuck',
        battery: {
            level: robotState.batPct,
            isLow: !isCharging && robotState.batPct < settings.lowBattery,
            isCharging,
        },
    };
}
