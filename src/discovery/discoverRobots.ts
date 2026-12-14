import { Logger } from 'homebridge';
import type { ResolvedConfig } from '../config';
import { CloudLoginError, loginToIRobotCloud } from './cloudLogin';
import { findRobotAddress } from './findRobotAddress';
import type { Robot } from './robot';
import { hasManualSettings, modelFromSku, supportsRoomCleaning } from './robotModel';

/**
 * Turn the config into the list of reachable robots, see the discovery spec.
 *
 * Everything runs in the plugin process and is asynchronous, so Homebridge keeps running while it waits.
 *
 * @returns The robots that were found; never rejects because of a single robot
 */
export async function discoverRobots(config: ResolvedConfig, log: Logger): Promise<Robot[]> {
    let robots: Robot[] = [];

    if (config.manualDiscovery) {
        log.info('Using manual discovery as per config');
        // Work on copies: discovery fills in the address and model, and must not change the user's config.
        robots = config.roombas.map(robot => ({ ...robot }) as Robot);
    } else {
        log.info('Logging into iRobot...');

        try {
            const cloudRobots = await loginToIRobotCloud(config.email, config.password);

            robots = cloudRobots.map(robot => ({ ...robot }) as Robot);

            // Never log the robots themselves: they hold the password of every robot on the account.
            log.debug('iRobot login succeeded, robots found:', robots.length);
        } catch (error) {
            log.error('Failed to login to iRobot, see below for details');
            // Messages of CloudLoginError never contain credentials. Other errors are logged by name only to be safe.
            log.error(error instanceof CloudLoginError ? error.message : 'Unexpected error while contacting iRobot.');
        }
    }

    robots = withoutDuplicates(robots, log);

    // Robots are looked up at the same time: each unreachable robot costs about 25 seconds, and they must not add up.
    const results = await Promise.all(robots.map(robot => configureRobot(robot, log)));

    return results.filter((robot): robot is Robot => robot !== undefined);
}

/**
 * Keep the first entry of every BLID. A robot allows one connection at a time, so two entries for the same robot would
 * take the connection from each other forever, and both would claim the same HomeKit identity (the UUID comes from the BLID).
 */
function withoutDuplicates(robots: Robot[], log: Logger): Robot[] {
    const seen = new Set<string>();

    return robots.filter((robot) => {
        if (!robot.blid) {
            return true; // reported later, with the name of the robot
        }
        if (seen.has(robot.blid)) {
            log.error('Skipping roomba:', robot.name, 'because another robot in the config has the same blid. Every robot needs its own blid.');

            return false;
        }
        seen.add(robot.blid);

        return true;
    });
}

/**
 * Complete one robot with its address, model and room support.
 *
 * @returns The robot, or `undefined` when it is skipped (missing credentials) or unreachable
 */
async function configureRobot(robot: Robot, log: Logger): Promise<Robot | undefined> {
    if (!robot.name || !robot.blid || !robot.password) {
        log.error('Skipping configuration for roomba:', robot.name, 'due to missing name, blid or password');

        return undefined;
    }

    if (hasManualSettings(robot)) {
        log.info('Using the address and model from the config for roomba:', robot.name);

        robot.model = robot.model || modelFromSku(robot.info?.sku ?? '');
        robot.multiRoom = robot.multiRoom ?? supportsRoomCleaning(robot.model);
        robot.info = { ...robot.info, sw: robot.info?.sw ?? '' };

        return robot;
    }

    log.info('Configuring roomba:', robot.name);

    const found = await findRobotAddress(robot.blid, { onError: error => log.debug('Network problem while looking for', robot.name, error.message) });

    if (!found) {
        log.error('Failed to connect roomba:', robot.name, 'because it did not answer on the network');
        log.error('This usually happens if the Roomba is not on the same network as Homebridge, or the Roomba is not reachable from the network');
        log.warn('Not creating an accessory for unreachable Roomba:', robot.name);

        return undefined;
    }

    const { ip, ...robotInfo } = found;

    robot.ip = ip;
    robot.model = modelFromSku(robotInfo.sku ?? '');
    robot.multiRoom = supportsRoomCleaning(robot.model, robotInfo.cap);
    robot.info = { ...robotInfo, sw: robotInfo.sw ?? '' };

    return robot;
}
