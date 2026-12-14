import dorita980 from '@karlvr/dorita980';
import type { Robot } from '../discovery/robot';
import type { RobotState } from '../types/robotState';
import { initialCipherIndex, ROBOT_CIPHERS, shouldTryDifferentCipher } from './ciphers';
import type { RobotLog } from './robotLog';

/** Look at this many seconds of reconnect attempts to decide if the robot is in a reconnect storm. */
export const RECONNECT_STORM_WINDOW_MS = 30_000;

/** More reconnect attempts than this within the window count as a storm. */
export const RECONNECT_STORM_MAX_ATTEMPTS = 5;

/**
 * After a storm the plugin stops and tries again after the first of these waits. Each storm in a row moves one step
 * further, and the last step repeats. A short outage (a router restart, a robot that reboots) then costs half a minute,
 * and a robot that stays away does not get hammered. A connection that works again starts over at the first step.
 */
export const RECONNECT_BACKOFF_STEPS_MS = [30_000, 60_000, 2 * 60_000, 5 * 60_000];

function formatWait(ms: number): string {
    return ms >= 60_000 ? `${ms / 60_000} minute${ms === 60_000 ? '' : 's'}` : `${ms / 1000} seconds`;
}

/**
 * The MQTT connection to one robot.
 *
 * It owns the `@karlvr/dorita980` client and everything about keeping it alive: the cipher choice, reconnect storms and
 * clean-up. The rest of the plugin only asks `isConnected`, sends commands through `commands` and receives states.
 * See `specs/accessory.md` (Connection).
 */
export class RobotConnection {
    private client: dorita980.Local | undefined;
    private connected = false;
    private stopped = false;
    private cipherIndex: number;
    private reconnectTimes: number[] = [];
    private retryTimer: NodeJS.Timeout | undefined;
    /** How many storms in a row ended in a pause. Reset when a connection is made. */
    private stormCount = 0;

    /**
     * @param robot - The robot to connect to
     * @param log - The log of this robot
     * @param onState - Called with every state the robot reports
     */
    constructor(
        private readonly robot: Robot,
        private readonly log: RobotLog,
        private readonly onState: (state: RobotState) => void,
    ) {
        this.cipherIndex = initialCipherIndex(robot);
    }

    /**
     * True while the MQTT session is live. It is not saved in `accessory.context`: Homebridge writes that to disk, and a
     * saved value would be wrong after a restart. mqtt.js emits `reconnect` when an attempt *starts*, so that alone
     * does not make this true.
     */
    get isConnected(): boolean {
        return this.connected;
    }

    /** The client to send commands to (`clean`, `dock`, ...). Only use it while `isConnected` is true. */
    get commands(): dorita980.Local {
        if (!this.client) {
            throw new Error('The robot connection is not started');
        }

        return this.client;
    }

    /** Open the connection. An earlier client of this connection is closed first, so nothing is left behind. */
    connect(): void {
        this.stopped = false;
        this.closeClient();
        this.reconnectTimes = [];

        try {
            const client = new dorita980.Local(
                this.robot.blid,
                this.robot.password,
                this.robot.ip,
                this.robot.info.ver !== undefined ? parseInt(this.robot.info.ver) as 2 | 3 : 2,
                { ciphers: ROBOT_CIPHERS[this.cipherIndex] },
            );

            this.client = client;
            this.listenTo(client);
        } catch (err) {
            this.log.error('could not start the connection:', String(err));
        }
    }

    /** Close the connection for good (Homebridge is shutting down). Also cancels a planned retry. */
    disconnect(): void {
        this.stopped = true;
        clearTimeout(this.retryTimer);
        this.retryTimer = undefined;
        this.closeClient();
    }

    private listenTo(client: dorita980.Local): void {
        client.on('connect', () => {
            this.connected = true;
            this.stormCount = 0;
            this.log.info('connected');
        }).on('offline', () => {
            this.connected = false;
            this.log.warn('went offline');
        }).on('reconnect', () => {
            this.log.info('trying to reconnect');
            this.countReconnect();
        }).on('close', () => {
            this.connected = false;

            if (this.stopped) {
                this.log.info('connection closed');
            } else {
                this.log.warn('connection closed');
            }
        }).on('state', (state) => {
            this.onState(state);
        }).on('error', (error) => {
            this.log.error('connection error:', String(error));

            if (shouldTryDifferentCipher(error) && this.cipherIndex < ROBOT_CIPHERS.length - 1) {
                this.cipherIndex += 1;
                this.log.warn('trying a different cipher:', ROBOT_CIPHERS[this.cipherIndex]);
                this.connect();
            }
        });
    }

    /** Stop when the robot reconnects too often in a short time, and try again later. */
    private countReconnect(): void {
        this.reconnectTimes.push(Date.now());

        if (this.reconnectTimes.length <= RECONNECT_STORM_MAX_ATTEMPTS) {
            return;
        }
        this.reconnectTimes.shift();

        const windowMs = this.reconnectTimes[this.reconnectTimes.length - 1] - this.reconnectTimes[0];

        if (windowMs > RECONNECT_STORM_WINDOW_MS) {
            return;
        }

        const waitMs = RECONNECT_BACKOFF_STEPS_MS[Math.min(this.stormCount, RECONNECT_BACKOFF_STEPS_MS.length - 1)];

        this.stormCount += 1;
        this.log.error(
            `has been reconnecting too many times in the last ${RECONNECT_STORM_WINDOW_MS / 1000} seconds, stopping.\n` +
            'The Roomba may be switched off or out of Wi-Fi range, or something else is connected to it.\n' +
            'A Roomba allows only one connection at a time, so close any other app or service that uses it.\n' +
            'If this error persists, restart Homebridge or the Roomba. It is also possible that the IP address of the Roomba has changed.',
        );
        this.closeClient();
        this.log.error(`has been stopped, trying again in ${formatWait(waitMs)}...`);

        this.retryTimer = setTimeout(() => {
            this.retryTimer = undefined;
            this.connect();
        }, waitMs);
    }

    /**
     * End the current client and forget its listeners, also when it is not connected: mqtt.js keeps reconnecting
     * until `end()` is called. A listener for `error` stays, because an `error` event nobody listens to would crash
     * Homebridge, and a closing client can still emit one.
     */
    private closeClient(): void {
        const client = this.client;

        this.client = undefined;
        this.connected = false;

        if (client) {
            client.removeAllListeners();
            client.on('error', () => undefined);
            client.end();
        }
    }
}
