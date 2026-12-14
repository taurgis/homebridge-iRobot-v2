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
 * @param wasBatteryLevel - The last known battery level. It stays when a state message has no usable `batPct`.
 */
export function toHomeKitState(robotState: RobotState, settings: HomeKitStateSettings, wasBinFull: boolean, wasBatteryLevel = 50): HomeKitState {
    const mission = robotState.cleanMissionStatus;
    const isCleaning = isRobotActive(settings.status, mission);
    const isCharging = mission.phase === 'charge';
    const level = batteryLevel(robotState.batPct, wasBatteryLevel);

    return {
        isCleaning,
        fanState: isCleaning ? 'blowing' : isEveInactive(settings.eveStatus, mission) ? 'inactive' : 'idle',
        isBinFull: robotState.bin ? !!robotState.bin.full : wasBinFull,
        isStuck: mission.phase === 'stuck',
        battery: {
            level,
            isLow: !isCharging && level < settings.lowBattery,
            isCharging,
        },
    };
}

/**
 * A battery level HomeKit accepts: a whole percentage from 0 to 100. Anything else (a missing field, text, `null`)
 * keeps the last known level, because HomeKit rejects such a value and Homebridge logs a warning for every message.
 * A number outside the range is clamped.
 */
function batteryLevel(reported: unknown, last: number): number {
    return typeof reported === 'number' && Number.isFinite(reported) ? Math.min(100, Math.max(0, Math.round(reported))) : last;
}
