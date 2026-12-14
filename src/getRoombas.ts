import { execFile } from 'child_process';
import { Logger } from 'homebridge';
import type { ResolvedConfig } from './config';

/** The cloud login makes two HTTPS calls; it should never take this long. */
const CLOUD_LOGIN_TIMEOUT_MS = 60_000;

/** The address lookup tries up to 5 times with 5 seconds each (see `scripts/getRoombaIP.js`), plus some margin. */
const ADDRESS_LOOKUP_TIMEOUT_MS = 40_000;

/**
 * Run one of the discovery scripts and resolve with what it printed.
 *
 * The script runs in its own process, so waiting for it does not block Homebridge. It uses the same Node that runs
 * Homebridge (`process.execPath`), so it also works when `node` is not on the PATH. A script that does not finish in
 * time is stopped. This never rejects: a script that cannot start, exits with an error or is stopped just gives
 * whatever text it printed before.
 *
 * Secrets go in `input`, which is written to the script's stdin. Never put a password in `args`: the arguments of a
 * running process are visible to every user on the machine.
 *
 * @param script - File name in `scripts/`
 * @param args - Arguments for the script (no secrets)
 * @param timeout - Milliseconds before the script is stopped
 * @param input - Text for the script's stdin
 */
function runScript(script: string, args: string[], timeout: number, input?: string): Promise<{ stdout: string, stderr: string }> {
    return new Promise((resolve) => {
        const child = execFile(process.execPath, [__dirname + '/scripts/' + script, ...args], { timeout }, (_error, stdout, stderr) => {
            resolve({ stdout: stdout?.toString() ?? '', stderr: stderr?.toString() ?? '' });
        });

        // A script that exits early closes its stdin; the write error is not interesting then.
        child?.stdin?.on('error', () => undefined);
        child?.stdin?.end(input ?? '');
    });
}

/**
 * Turn the config into the list of reachable robots, see the discovery spec.
 *
 * @returns The robots that were found; never rejects because of a single robot
 */
export async function getRoombas(config: ResolvedConfig, log: Logger): Promise<Robot[]> {
    let robots: Robot[] = [];

    if (config.manualDiscovery) {
        log.info('Using manual discovery as per config');
        // Work on copies: discovery fills in the address and model, and must not change the user's config.
        robots = config.roombas.map(robot => ({ ...robot }) as Robot);
    } else {
        log.info('Logging into iRobot...');

        const { stdout, stderr } = await runScript('getRoombaCredentials.js', [], CLOUD_LOGIN_TIMEOUT_MS, JSON.stringify({ email: config.email, password: config.password }));

        try {
            const parsed: unknown = JSON.parse(stdout);

            if (!Array.isArray(parsed)) {
                throw new Error('Not a list of robots');
            }

            robots = parsed as Robot[];

            // Never log the parsed output: it holds the password of every robot on the account.
            log.debug('iRobot login succeeded, robots found:', robots.length);
        } catch {
            // The script reports problems on stderr and never prints credentials there (it is the only text we log).
            log.error('Failed to login to iRobot, see below for details');
            log.error(stderr.trim() || stdout.trim() || 'The login script printed nothing (it may have timed out).');
        }
    }

    // Robots are looked up at the same time: each unreachable robot costs about 25 seconds, and they must not add up.
    const results = await Promise.all(robots.map(robot => configureRobot(robot, log)));
    const goodRoombas: Robot[] = results.filter((robot): robot is Robot => robot !== undefined);

    return goodRoombas;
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

        robot.model = robot.model || getModel(robot.info?.sku ?? '');
        robot.multiRoom = robot.multiRoom ?? getMultiRoom(robot.model);
        robot.info = { ...robot.info, sw: robot.info?.sw ?? '' };

        return robot;
    }

    log.info('Configuring roomba:', robot.name);

    const robotIP = (await runScript('getRoombaIP.js', [robot.blid], ADDRESS_LOOKUP_TIMEOUT_MS)).stdout;

    try {
        const { ip, ...robotInfo } = JSON.parse(robotIP) as Robot['info'] & { ip: string, sku: string };

        robot.ip = ip;
        robot.model = getModel(robotInfo.sku);
        robot.multiRoom = getMultiRoom(robot.model, robotInfo.cap);
        robot.info = robotInfo;

        return robot;
    } catch {
        log.error('Failed to connect roomba:', robot.name, 'with error:', robotIP);
        log.error('This usually happens if the Roomba is not on the same network as Homebridge, or the Roomba is not reachable from the network');
        log.warn('Not creating an accessory for unreachable Roomba:', robot.name);

        return undefined;
    }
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

/** What the plugin keeps of a robot in `accessory.context.device` (Homebridge saves it to disk). It has no password. */
export type CachedRobot = Omit<Robot, 'password' | 'info'> & { info: Pick<Robot['info'], 'mac' | 'sw' | 'ver' | 'sku' | 'serialNum'> };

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
