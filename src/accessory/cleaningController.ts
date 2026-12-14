import type { PlatformAccessory } from 'homebridge';
import type { ResolvedConfig } from '../config';
import { roomKey } from '../rooms';
import type { RoombaContext } from '../types/roombaContext';
import type { RobotConnection } from './robotConnection';
import type { RobotLog } from './robotLog';

/** After HomeKit turns a robot with rooms on, wait this long so that scenes can still change the room selection. */
export const SCENE_SETTLE_DELAY_MS = 1000;

/** The second command of an off action (for example `dock`) is sent this long after the first one (`pause`). */
export const SECOND_OFF_ACTION_DELAY_MS = 5000;

/**
 * Starts and stops cleaning: the commands behind the on/off switch in HomeKit. See `specs/accessory.md` (Commands).
 *
 * It also remembers whether the next start cleans everywhere or only the selected rooms (`isRoomMode`).
 */
export class CleaningController {
    /** True when the next start cleans the selected rooms and not the whole home. */
    isRoomMode = false;

    private isStarting = false;
    private secondActionTimer: NodeJS.Timeout | undefined;

    /**
     * @param connection - The robot connection
     * @param log - The log of this robot
     * @param accessory - The accessory whose context holds the saved maps and the selected rooms
     * @param offAction - What "off" does (from the settings)
     * @param supportsRooms - Whether the robot has room support (this adds a short delay before a start)
     */
    constructor(
        private readonly connection: RobotConnection,
        private readonly log: RobotLog,
        private readonly accessory: PlatformAccessory<RoombaContext>,
        private readonly offAction: ResolvedConfig['offAction'],
        private readonly supportsRooms: boolean,
    ) {}

    /** HomeKit turned the robot on (`true`) or off (`false`). Commands are dropped while the robot is disconnected. */
    async setActive(turnOn: boolean): Promise<void> {
        if (!this.connection.isConnected) {
            return;
        }

        // The second command of an earlier "off" (usually `dock`) must not run over this new command: turning the robot
        // on again within the delay would otherwise send it back to the dock.
        this.cancelSecondAction();

        try {
            if (turnOn) {
                this.scheduleStart();
            } else {
                await this.stop();
            }
        } catch (err) {
            this.log.warn('could not set the robot to', turnOn ? 'clean' : this.offAction.first);
            this.log.error(String(err));
            this.isStarting = false;
        }
    }

    /** Forget the second command of the last "off", if it has not run yet. */
    private cancelSecondAction(): void {
        clearTimeout(this.secondActionTimer);
        this.secondActionTimer = undefined;
    }

    private scheduleStart(): void {
        if (this.isStarting) {
            this.log.info('is already starting a cycle, skipping');

            return;
        }
        this.isStarting = true;

        // Give scenes a chance to change the room selection first.
        setTimeout(() => void this.startSafely(), this.supportsRooms ? SCENE_SETTLE_DELAY_MS : 0);
    }

    private async stop(): Promise<void> {
        const { first, second } = this.offAction;

        await this.connection.commands[first]();
        this.log.info('stopping the clean cycle');

        if (second) {
            this.secondActionTimer = setTimeout(() => {
                this.secondActionTimer = undefined;
                void this.runSecondAction(second);
            }, SECOND_OFF_ACTION_DELAY_MS);
        }
        this.isStarting = false;
    }

    /** Start cleaning after the delay. Errors are logged here, because nobody awaits this call. */
    private async startSafely(): Promise<void> {
        try {
            await this.start();
        } catch (err) {
            this.log.warn('could not start cleaning');
            this.log.error(String(err));
        } finally {
            // Always allow the next start, also when the robot refused this one.
            this.isStarting = false;
        }
    }

    /** Send the second command of the off action (for example `dock`). Errors are logged here, because nobody awaits this call. */
    private async runSecondAction(second: 'dock' | 'find'): Promise<void> {
        this.log.info('executing second action:', second);

        try {
            await this.connection.commands[second]();
        } catch (err) {
            this.log.error(`could not ${second}:`, String(err));
        }
    }

    /**
     * Send the start command: whole home, or the selected rooms in room-by-room mode.
     *
     * Room-by-room mode with no room selected does nothing but log a warning, because there is nothing to clean.
     */
    private async start(): Promise<void> {
        const robot = this.connection.commands;

        this.log.info('starting a clean cycle. Room by room:', this.isRoomMode);

        if (!this.isRoomMode) {
            await robot.clean();
            await robot.resume();

            return;
        }

        const { maps, activeMap, activeRooms = [] } = this.accessory.context;
        const map = activeMap === undefined ? undefined : maps?.[activeMap];

        if (!map || activeRooms.length === 0) {
            this.log.warn('room-by-room mode is on but no room is switched on, nothing to clean');

            return;
        }

        const mission = {
            ordered: 1,
            pmap_id: map.pmap_id,
            user_pmapv_id: map.user_pmapv_id,
            // `ordered: 1` makes the robot clean in this order, so keep the order in which the user switched the rooms on.
            regions: activeRooms.flatMap(key => map.regions.filter(region => roomKey(region.region_id, region.type) === key)),
        };

        this.log.debug('clean room mission:\n', JSON.stringify(mission));
        await robot.cleanRoom(mission);
    }
}
