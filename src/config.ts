import type { PlatformConfig } from 'homebridge';
import { OffAction, parseOffAction } from './offAction';
import type { Robot } from './discovery/robot';

/**
 * Plugin settings: what the user can write in `config.json`, and what the plugin works with after defaults are applied.
 *
 * Two rules keep this simple:
 * 1. Every default lives in `resolveConfig`, once. The rest of the plugin reads `ResolvedConfig`, which has no optional
 *    values, so it can never forget a default.
 * 2. Each default equals the `default` in `config.schema.json`. `test/configSchema.test.ts` checks this.
 *
 * Hand-written configs often leave options out, and the settings form only writes what the user changed, so a missing
 * value has to behave like the default.
 */

/** The settings as written in `config.json`. Everything except `name` is optional. */
export interface RoombaPlatformConfig extends PlatformConfig {
    email?: string;
    password?: string;
    /** Robots entered by hand. Used when `manualDiscovery` is on, and to override discovery. */
    roombas?: Partial<Robot>[];
    manualDiscovery?: boolean;
    accessoryType?: string;
    fanSpeed?: boolean;
    lowBattery?: number;
    offAction?: string;
    status?: string | boolean;
    eveStatus?: string | boolean;
    bin?: string;
    ignoreMultiRoomBin?: boolean;
    hideStuckSensor?: boolean;
    disableMultiRoom?: boolean;
}

/** The bin-full sensors the plugin can show for a robot. */
export type BinSensor = 'filter' | 'contact' | 'motion';

const BIN_SENSORS: BinSensor[] = ['filter', 'contact', 'motion'];

/** The settings after defaults are applied. Nothing here is optional, except the cloud login which has no default. */
export interface ResolvedConfig {
    name: string;
    /** iRobot account e-mail for the cloud login. Empty when not set. */
    email: string;
    /** iRobot account password for the cloud login. Empty when not set. */
    password: string;
    manualDiscovery: boolean;
    roombas: Partial<Robot>[];
    /** `fan` shows the robot as a fan, `switch` as a plain switch. */
    accessoryType: 'fan' | 'switch';
    /** Show the cleaning power slider on the fan. */
    fanSpeed: boolean;
    /** Battery percentage below which HomeKit shows a low battery warning. */
    lowBattery: number;
    /** What HomeKit "off" does: a first command and an optional second one. */
    offAction: OffAction;
    /** `auto`, `true`, `false`, `key:value` or `inverted:key:value`. See `activeStatus.ts`. */
    status: string | boolean;
    eveStatus: string | boolean;
    /** Bin-full sensors to show. Empty means none (the setting `none`). */
    bin: BinSensor[];
    ignoreMultiRoomBin: boolean;
    hideStuckSensor: boolean;
    disableMultiRoom: boolean;
}

/** Read the `bin` setting (`filter:contact`, `none`, ...) into a list of sensors. Unknown words are ignored. */
export function parseBinSensors(setting: unknown): BinSensor[] {
    const text = typeof setting === 'string' ? setting : 'filter:contact';

    return text.split(':').filter((word): word is BinSensor => (BIN_SENSORS as string[]).includes(word));
}

/**
 * Apply the defaults to the settings the user wrote. The only place where defaults are chosen.
 *
 * @param raw - The platform config from Homebridge
 *
 * @returns A complete copy; `raw` is not changed
 */
export function resolveConfig(raw: RoombaPlatformConfig): ResolvedConfig {
    // A value of the wrong kind (a hand-written `"fanSpeed": "yes"`, `"status": 42`) must not reach the rest of the plugin:
    // it would fail later, inside an event handler, where nobody sees it. It falls back to the default instead.
    const flag = (value: unknown, fallback: boolean): boolean => typeof value === 'boolean' ? value : fallback;
    const statusText = (value: unknown): string | boolean => typeof value === 'string' || typeof value === 'boolean' ? value : 'auto';

    return {
        name: typeof raw.name === 'string' ? raw.name : 'iRobot',
        email: typeof raw.email === 'string' ? raw.email : '',
        password: typeof raw.password === 'string' ? raw.password : '',
        manualDiscovery: flag(raw.manualDiscovery, false),
        roombas: Array.isArray(raw.roombas) ? raw.roombas.filter((robot) => typeof robot === 'object' && robot !== null) : [],
        accessoryType: raw.accessoryType === 'switch' ? 'switch' : 'fan',
        fanSpeed: flag(raw.fanSpeed, true),
        lowBattery: typeof raw.lowBattery === 'number' && Number.isFinite(raw.lowBattery) ? raw.lowBattery : 20,
        offAction: parseOffAction(raw.offAction),
        status: statusText(raw.status),
        eveStatus: statusText(raw.eveStatus),
        bin: parseBinSensors(raw.bin),
        ignoreMultiRoomBin: flag(raw.ignoreMultiRoomBin, true),
        hideStuckSensor: flag(raw.hideStuckSensor, false),
        disableMultiRoom: flag(raw.disableMultiRoom, false),
    };
}
