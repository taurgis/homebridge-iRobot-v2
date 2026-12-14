import type { Robot } from './robot';

/**
 * Turn a robot's sku (stock keeping unit, the model code it reports) into a short model name.
 *
 * Series that start with `j i s c x m` keep their first two characters, and the 600 to 900 series
 * (`R` followed by the number) keep the number:
 *
 * - `i755020` becomes `i7`
 * - `j715020` becomes `j7`
 * - `R980020` becomes `980`
 * - anything else is returned as it is
 *
 * @param sku - The `sku` from the robot's answer, or a model name
 */
export function modelFromSku(sku: string): string {
    switch (sku.charAt(0)) {
        case 'j':
        case 'i':
        case 's':
        case 'c':
        case 'x':
        case 'm':
            return sku.substring(0, 2);
        case 'R':
            return sku.substring(1, 4);
        default:
            return sku;
    }
}

/**
 * Decide whether a robot can clean room by room.
 *
 * The robot announces this itself: its discovery reply lists capabilities, and `maps: 1` means it keeps maps.
 * That works for models this plugin has never seen. Older firmware may omit `cap`, so without it the
 * decision falls back to the model number (decision D5 in `architecture.md`).
 *
 * @param model - Model name from `modelFromSku`, for example `i7`
 * @param cap - The `cap` object from the discovery reply, when there is one
 */
export function supportsRoomCleaning(model: string, cap?: unknown): boolean {
    if (cap && typeof cap === 'object' && 'maps' in cap) {
        return (cap as { maps?: number }).maps === 1;
    }

    switch (model.charAt(0)) {
        case 's':
        case 'j':
            return parseInt(model.charAt(1)) > 4;
        case 'i':
            return parseInt(model.charAt(1)) > 2;
        case 'm':
            return parseInt(model.charAt(1)) === 6;
        default:
            return false;
    }
}

/**
 * True when the user turned off `autoConfig` and filled in the address and model by hand, so no network lookup is needed.
 * A robot with `autoConfig: false` but no address or model is looked up anyway, because it cannot work without them.
 */
export function hasManualSettings(robot: Partial<Robot>): boolean {
    return robot.autoConfig === false && !!robot.ip && !!(robot.model || robot.info?.sku);
}
