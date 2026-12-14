/**
 * The robot as the plugin knows it, and the part of it that is saved in Homebridge's cache.
 */

/** Details a robot tells about itself when it answers the address lookup (see `findRobotAddress.ts`). */
export interface RobotInfo {
    /** Serial number. */
    serialNum?: string;
    /** Protocol version of the local connection: 2 or 3. */
    ver?: string;
    hostname?: string;
    robotname?: string;
    robotid?: string;
    /** Hardware address of the network card. */
    mac?: string;
    /** Software (firmware) version. */
    sw: string;
    /** Stock keeping unit: the model code, for example `i715020`. */
    sku?: string;
    nc?: number;
    proto?: string;
    /** Capabilities, for example `{ maps: 1 }` when the robot keeps maps. */
    cap?: unknown;
}

/** One robot, complete enough to connect to it. */
export interface Robot {
    name: string;
    /** The robot's unique id. It is also the user name for the local connection. */
    blid: string;
    /** The password for the local connection. A secret: never log it and never save it in the cache. */
    password: string;
    /** `false` means the user typed `ip` and `model` into the config, so no address lookup runs. */
    autoConfig?: boolean;
    ip: string;
    /** Short model name such as `i7`, `j7` or `980`. */
    model: string;
    /** Whether the robot can clean room by room. */
    multiRoom: boolean;
    info: RobotInfo;
}

/** What the plugin keeps of a robot in `accessory.context.device` (Homebridge saves it to disk). It has no password. */
export type CachedRobot = Omit<Robot, 'password' | 'info'> & { info: Pick<RobotInfo, 'mac' | 'sw' | 'ver' | 'sku' | 'serialNum'> };

/**
 * Pick the parts of a robot that are safe and useful to save in Homebridge's accessory cache.
 *
 * The custom UI shows these values. The robot password is left out on purpose: the cache file is readable by anything
 * that can read the Homebridge folder, and the password is not needed there because discovery runs on every start.
 */
export function toCachedRobot(robot: Robot): CachedRobot {
    return {
        name: robot.name,
        blid: robot.blid,
        ip: robot.ip,
        model: robot.model,
        multiRoom: robot.multiRoom,
        info: {
            mac: robot.info?.mac,
            sw: robot.info?.sw,
            ver: robot.info?.ver,
            sku: robot.info?.sku,
            serialNum: robot.info?.serialNum,
        },
    };
}
