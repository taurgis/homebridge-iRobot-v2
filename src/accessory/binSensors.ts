import type { BinSensor, ResolvedConfig } from '../config';

/**
 * Which bin-full sensors to show: any of `filter`, `contact` and `motion`.
 *
 * Robots with room support empty their bin themselves, so they get no sensors unless `ignoreMultiRoomBin` is false.
 *
 * @param supportsRooms - Whether the robot has room support
 * @param config - The resolved platform config
 */
export function getBinSensors(supportsRooms: boolean, config: Pick<ResolvedConfig, 'bin' | 'ignoreMultiRoomBin'>): BinSensor[] {
    if (supportsRooms && config.ignoreMultiRoomBin) {
        return [];
    }

    return config.bin;
}
