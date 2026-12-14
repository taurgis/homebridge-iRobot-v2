import { spawnSync } from 'child_process';
import { Logger, PlatformConfig } from 'homebridge';

/** The cloud login makes two HTTPS calls; it should never take this long. */
const CLOUD_LOGIN_TIMEOUT_MS = 60_000;

/** The address lookup tries up to 5 times with 5 seconds each (see `scripts/getRoombaIP.js`), plus some margin. */
const ADDRESS_LOOKUP_TIMEOUT_MS = 40_000;

/**
 * Run one of the discovery scripts and return what it printed.
 *
 * The script runs with the same Node that runs Homebridge (`process.execPath`), so it also works when `node` is not on the PATH.
 * A script that does not finish in time is stopped.
 *
 * @param script - File name in `scripts/`
 * @param args - Arguments for the script
 * @param timeout - Milliseconds before the script is stopped
 */
function runScript(script: string, args: string[], timeout: number): { stdout: string, stderr: string } {
    const result = spawnSync(process.execPath, [__dirname + '/scripts/' + script, ...args], { timeout });

    return { stdout: result.stdout?.toString() ?? '', stderr: result.stderr?.toString() ?? '' };
}

export function getRoombas(email: string, password: string, log: Logger, config: PlatformConfig): Robot[] {
    let robots: Robot[] = [];

    if (config.manualDiscovery) {
        log.info('Using manual discovery as per config');
        robots = config.roombas || [];
    } else {
        log.info('Logging into iRobot...');

        const { stdout, stderr } = runScript('getRoombaCredentials.js', [email, password], CLOUD_LOGIN_TIMEOUT_MS);

        try {
            robots = JSON.parse(stdout);

            if (!Array.isArray(robots)) {
                throw new Error('Not a list of robots');
            }

            // Never log the parsed output: it holds the password of every robot on the account.
            log.debug('iRobot login succeeded, robots found:', robots.length);
        } catch {
            // The script reports problems on stderr and never prints credentials there (it is the only text we log).
            log.error('Failed to login to iRobot, see below for details');
            log.error(stderr.trim() || stdout.trim() || 'The login script printed nothing (it may have timed out).');
        }
    }

    const goodRoombas: Robot[] = [];
    const badRoombas: Robot[] = [];

    robots.forEach(robot => {
        if (!robot.name || !robot.blid || !robot.password) {
            log.error('Skipping configuration for roomba:', robot.name, 'due to missing name, blid or password');
            return;
        }

        if (hasManualSettings(robot)) {
            log.info('Using the address and model from the config for roomba:', robot.name);

            robot.model = robot.model || getModel(robot.info?.sku ?? '');
            robot.multiRoom = robot.multiRoom ?? getMultiRoom(robot.model);
            robot.info = { ...robot.info, sw: robot.info?.sw ?? '' };

            goodRoombas.push(robot);
        } else {
            log.info('Configuring roomba:', robot.name);

            const robotIP = runScript('getRoombaIP.js', [robot.blid], ADDRESS_LOOKUP_TIMEOUT_MS).stdout;

            try {
                const robotInfo = JSON.parse(robotIP);

                robot.ip = robotInfo.ip;
                delete robotInfo.ip;
                robot.model = getModel(robotInfo.sku);
                robot.multiRoom = getMultiRoom(robot.model, robotInfo.cap);
                robot.info = robotInfo;

                goodRoombas.push(robot);
            } catch {
                try {
                    log.error('Failed to connect roomba:', robot.name, 'with error:', robotIP);
                    log.error('This usually happens if the Roomba is not on the same network as Homebridge, or the Roomba is not reachable from the network');
                } finally {
                    badRoombas.push(robot);
                }
            }
        }
    });

    for (const roomba of badRoombas) {
        log.warn('Not creating an accessory for unreachable Roomba:', roomba.name);
    }

    return goodRoombas;
}

/**
 * True when the user turned off `autoConfig` and filled in the address and model by hand, so no network lookup is needed.
 * A robot with `autoConfig: false` but no address or model is looked up anyway, because it cannot work without them.
 */
export function hasManualSettings(robot: Partial<Robot>): boolean {
    return robot.autoConfig === false && !!robot.ip && !!(robot.model || robot.info?.sku);
}

export function getModel(sku: string): string {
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
 * decision falls back to the model number.
 *
 * @param model - Model name derived from the sku, for example `i7`
 * @param cap - The `cap` object from the discovery reply, when there is one
 */
export function getMultiRoom(model: string, cap?: unknown): boolean {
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
export interface Robot {
  'name': string,
  'blid': string,
  'password': string,
  'autoConfig'?: boolean,
  'ip': string,
  'model': string,
  'multiRoom': boolean,
  'info': {
    'serialNum'?: string,
    'ver'?: string,
    'hostname'?: string,
    'robotname'?: string,
    'robotid'?: string,
    'mac'?: string,
    'sw': string,
    'sku'?: string,
    'nc'?: number,
    'proto'?: string,
    'cap'?: unknown,
  },
}
