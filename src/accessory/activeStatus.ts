import type { CleanMissionStatus } from '../types/robotState';

/** Values of `cleanMissionStatus.cycle` that mean the robot is working. */
export const CLEANING_CYCLES = ['clean', 'quick', 'spot'];

/**
 * Check a `status` or `eveStatus` setting against the robot's mission status.
 *
 * The setting is `true` or `false` (also as the text "true" or "false", which is what the settings form writes),
 * `key:value` (the mission status has this value) or `inverted:key:value` (it does not).
 *
 * @param setting - The setting, for example `phase:run` or `inverted:phase:charge`
 * @param mission - The robot's `cleanMissionStatus`
 */
export function matchesStatus(setting: string | boolean, mission: CleanMissionStatus): boolean {
    if (typeof setting === 'boolean') {
        return setting;
    }
    if (setting === 'true' || setting === 'false') {
        return setting === 'true';
    }

    const [first, second, third] = setting.split(':');

    if (first === 'inverted') {
        return mission[second] !== third;
    }

    return mission[first] === second;
}

/**
 * Decide whether HomeKit should show the robot as on.
 *
 * With the setting `auto` the robot counts as on while it runs a cleaning cycle (`clean`, `quick`, `spot`), which covers
 * every model family: i, j, s and Braava report `clean`, the 600 and 900 series report `quick`.
 * Any other setting is read by `matchesStatus`.
 */
export function isRobotActive(setting: string | boolean, mission: CleanMissionStatus): boolean {
    return setting === 'auto' ? CLEANING_CYCLES.includes(mission.cycle) : matchesStatus(setting, mission);
}

/** Decide whether Eve should show the robot as inactive. With `auto` that is whenever it is not in a cleaning cycle. */
export function isEveInactive(setting: string | boolean, mission: CleanMissionStatus): boolean {
    return setting === 'auto' ? !CLEANING_CYCLES.includes(mission.cycle) : matchesStatus(setting, mission);
}
