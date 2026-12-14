import type { CachedRobot } from '../discovery/robot';
import type { SavedMap } from './robotState';

/**
 * What the plugin saves in `accessory.context`. Homebridge writes this to disk, so it holds no password and no
 * state that changes at run time (such as the connection state).
 *
 * This is a `type` and not an `interface` on purpose: Homebridge requires the context to be a `Record<string, unknown>`,
 * and only a type alias fits that.
 */
export type RoombaContext = {
    /** The robot as found in the last run, for the settings page. */
    robot: CachedRobot;
    /** Old name of `robot`. Removed on the first start of this version; only the settings page still reads it for old caches. */
    device?: never;
    /** Maps learned from missions started in the iRobot app. See `specs/rooms.md`. */
    maps?: SavedMap[];
    /** Index in `maps` of the map the selected rooms belong to. */
    activeMap?: number;
    /** Keys (`<region_id>:<type>`) of the selected rooms, in the order they were switched on. */
    activeRooms?: string[];
};
