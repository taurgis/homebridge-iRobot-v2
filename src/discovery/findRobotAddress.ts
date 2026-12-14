import dgram from 'node:dgram';
import type { RobotInfo } from './robot';

/** What a robot answers to the discovery message: its address plus the details of `RobotInfo`. */
export type RobotLookup = Partial<RobotInfo> & { ip: string, hostname: string };

export interface FindRobotAddressOptions {
    /** How many times the question is asked. Default 5. */
    attempts?: number;
    /** How long to wait for an answer after each question, in milliseconds. Default 5000. */
    waitMs?: number;
    /** Where the question is sent. Default: broadcast on the local network. */
    address?: string;
    /** UDP port the robots listen on. Default 5678. */
    port?: number;
    /** Called with problems with the network socket, for the debug log. */
    onError?: (error: Error) => void;
}

/** The text that makes a robot answer. */
const DISCOVERY_MESSAGE = 'irobotmcs';

/**
 * Find a robot on the local network by its blid.
 *
 * A robot answers the UDP message `irobotmcs` on port 5678 with a line of JSON. Its hostname is
 * `Roomba-<blid>` or `iRobot-<blid>`, which tells the answers of different robots apart.
 * The question is asked up to `attempts` times, so a robot that is not there costs `attempts * waitMs`.
 * Everything runs in the plugin process and is asynchronous, so Homebridge keeps running while it waits.
 *
 * @param blid - The robot's unique id
 * @param options - Mostly for tests; the defaults are what the plugin uses
 *
 * @returns The robot's answer, or `undefined` when no robot with this blid answered
 */
export async function findRobotAddress(blid: string, options: FindRobotAddressOptions = {}): Promise<RobotLookup | undefined> {
    const { attempts = 5 } = options;

    for (let attempt = 1; attempt <= attempts; attempt++) {
        const found = await askOnce(blid, options);

        if (found) {
            return found;
        }
    }

    return undefined;
}

/** Ask the network once and wait for the answer of this robot. */
function askOnce(blid: string, { waitMs = 5000, address = '255.255.255.255', port = 5678, onError }: FindRobotAddressOptions): Promise<RobotLookup | undefined> {
    return new Promise((resolve) => {
        const socket = dgram.createSocket('udp4');
        let isFinished = false;

        const finish = (result: RobotLookup | undefined) => {
            if (isFinished) {
                return;
            }
            isFinished = true;
            clearTimeout(timer);
            socket.close();
            resolve(result);
        };
        const timer = setTimeout(() => finish(undefined), waitMs);

        socket.on('error', (error) => {
            onError?.(error);
            finish(undefined);
        });

        socket.on('message', (message) => {
            const answer = parseAnswer(message, blid);

            if (answer) {
                finish(answer);
            }
        });

        socket.bind(() => {
            socket.setBroadcast(true);
            socket.send(Buffer.from(DISCOVERY_MESSAGE), port, address, (error) => {
                if (error) {
                    onError?.(error);
                    finish(undefined);
                }
            });
        });
    });
}

/** Read one answer. Returns it only when it comes from the robot with this blid. */
function parseAnswer(message: Buffer, blid: string): RobotLookup | undefined {
    try {
        const answer = JSON.parse(message.toString()) as Partial<RobotLookup>;
        const [prefix, id] = (answer.hostname ?? '').split('-');

        if (answer.ip && (prefix === 'Roomba' || prefix === 'iRobot') && id === blid) {
            return answer as RobotLookup;
        }
    } catch {
        // Other devices on the network may answer with something that is not JSON. Ignore them.
    }

    return undefined;
}
