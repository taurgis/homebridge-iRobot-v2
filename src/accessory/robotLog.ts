import type { Logger } from 'homebridge';

/** A logger that puts the robot's name in front of every message, so a log with two robots stays readable. */
export interface RobotLog {
    debug(message: string, ...parameters: unknown[]): void;
    info(message: string, ...parameters: unknown[]): void;
    warn(message: string, ...parameters: unknown[]): void;
    error(message: string, ...parameters: unknown[]): void;
}

/**
 * Make a logger for one robot. Messages look like `[Kitchen] connected`.
 *
 * Levels: `info` for normal events, `warn` for something the user can fix or that goes away by itself (a lost
 * connection, a wrong setting), `error` for something that is broken, `debug` for details.
 *
 * @param log - The Homebridge logger
 * @param robotName - The name of the robot
 */
export function createRobotLog(log: Logger, robotName: string): RobotLog {
    // `%` starts a placeholder in Homebridge's log format, so a `%` in a robot name must be doubled.
    const prefix = `[${robotName.replace(/%/g, '%%')}] `;

    return {
        debug: (message, ...parameters) => log.debug(prefix + message, ...parameters),
        info: (message, ...parameters) => log.info(prefix + message, ...parameters),
        warn: (message, ...parameters) => log.warn(prefix + message, ...parameters),
        error: (message, ...parameters) => log.error(prefix + message, ...parameters),
    };
}
