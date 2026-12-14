/**
 * Cleaning power: how hard the robot works, mapped to the 0-100 slider HomeKit shows on a fan.
 *
 * Two kinds of robot have a setting for this:
 * - Vacuums with carpet boost (`cap.carpetBoost` is 1) have three modes, built from the preferences `carpetBoost`
 *   and `vacHigh`: Eco (both off), Automatic (`carpetBoost` on) and Performance (`vacHigh` on).
 * - Braava mops report `padWetness`, how much water the pad gets, from 1 (low) to 3 (high).
 *
 * Both have three levels, so both use the same slider: the lower third is level 1, the middle third level 2 and the
 * upper third level 3. The slider sits at 33, 66 or 100 when the robot reports a level.
 *
 * The preference names and the three modes follow the Home Assistant roomba integration and dorita980 (both MIT).
 */

export type PowerKind = 'carpetBoost' | 'wetness';
export type CarpetMode = 'eco' | 'auto' | 'performance';

/** The part of the robot state this module reads. */
export interface PowerState {
    cap?: { carpetBoost?: number };
    carpetBoost?: boolean;
    vacHigh?: boolean;
    padWetness?: { disposable?: number, reusable?: number };
}

/**
 * Find out which power setting a robot has, if any.
 *
 * @param state - The reported robot state
 *
 * @returns `wetness` for a mop, `carpetBoost` for a vacuum with the setting, or `undefined` when there is none
 */
export function getPowerKind(state: PowerState): PowerKind | undefined {
    if (state.padWetness && typeof state.padWetness.disposable === 'number') {
        return 'wetness';
    }
    if (state.cap?.carpetBoost === 1 && typeof state.carpetBoost === 'boolean') {
        return 'carpetBoost';
    }

    return undefined;
}

/** The three levels as a slider position. */
const LEVEL_TO_SPEED = [33, 66, 100];

/** Slider position (0-100) to level 1, 2 or 3. */
function speedToLevel(speed: number): 1 | 2 | 3 {
    return speed <= 33 ? 1 : speed <= 66 ? 2 : 3;
}

export function carpetModeOf(state: PowerState): CarpetMode {
    if (state.carpetBoost) {
        return 'auto';
    }

    return state.vacHigh ? 'performance' : 'eco';
}

const CARPET_ORDER: CarpetMode[] = ['eco', 'auto', 'performance'];

/** Current power as a slider position, or `undefined` when the robot has no power setting. */
export function getPowerSpeed(state: PowerState): number | undefined {
    switch (getPowerKind(state)) {
        case 'carpetBoost':
            return LEVEL_TO_SPEED[CARPET_ORDER.indexOf(carpetModeOf(state))];
        case 'wetness':
            return LEVEL_TO_SPEED[Math.min(3, Math.max(1, state.padWetness!.disposable!)) - 1];
        default:
            return undefined;
    }
}

/** The carpet mode a slider position selects. */
export function speedToCarpetMode(speed: number): CarpetMode {
    return CARPET_ORDER[speedToLevel(speed) - 1];
}

/** The pad wetness a slider position selects. Disposable and reusable pads always get the same value. */
export function speedToWetness(speed: number): { disposable: number, reusable: number } {
    const level = speedToLevel(speed);

    return { disposable: level, reusable: level };
}

export const CARPET_MODE_NAMES: Record<CarpetMode, string> = { eco: 'Eco', auto: 'Automatic', performance: 'Performance' };
