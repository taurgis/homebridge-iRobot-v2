import type { LastCommand, MapRegion, SavedMap } from './types/robotState';

/**
 * Room switches: which rooms are selected for the next room-by-room clean.
 *
 * A room is identified by the key `<region_id>:<type>`, the same value the robot uses in a mission.
 */

/** The key of a room in the list of selected rooms. */
export function roomKey(regionId: string | undefined, type: string | undefined): string {
    return `${regionId}:${type}`;
}

/**
 * Select or unselect one room. Changes the list in place and leaves every other room alone.
 *
 * @param activeRooms - The selected room keys
 * @param key - The room to change
 * @param on - `true` to select the room, `false` to unselect it
 */
export function setRoomActive(activeRooms: string[], key: string, on: boolean): void {
    const index = activeRooms.indexOf(key);

    if (on && index === -1) {
        activeRooms.push(key);
    } else if (!on && index !== -1) {
        activeRooms.splice(index, 1);
    }
}

/**
 * The name of a room switch in HomeKit, for example `Roomba i7 Room 3`. The robot's name comes first, because the
 * Homebridge UI lists every service on its own tile and the switches of two robots would otherwise look the same.
 * A second map adds `Map <n>` (counted from 1) so the rooms of different maps stay apart. A zone (`zid`) is called a zone.
 *
 * @param robotName - The name of the robot
 * @param mapIndex - The index of the map in the saved maps (from 0)
 * @param mapCount - How many maps are saved
 * @param region - The room
 */
export function roomSwitchName(robotName: string, mapIndex: number, mapCount: number, region: MapRegion): string {
    const kind = region.type === 'zid' ? 'Zone' : 'Room';
    const map = mapCount > 1 ? ` Map ${mapIndex + 1}` : '';

    return `${robotName}${map} ${kind} ${region.region_id}`;
}

/**
 * The subtype of a room switch: `<map index>:<region_id>:<type>`.
 *
 * A subtype is the stable id of a HomeKit service on one accessory. The display name of the switch is not stable,
 * so the plugin always finds a room switch by this value.
 */
export function roomSwitchSubtype(mapIndex: number, regionId: string | undefined, type: string | undefined): string {
    return `${mapIndex}:${regionId}:${type}`;
}

/** True for a subtype made by `roomSwitchSubtype` (two colons). Other services use names such as `Main-Service`. */
export function isRoomSwitchSubtype(subtype: string | undefined): boolean {
    return subtype !== undefined && /^\d+:[^:]*:[^:]*$/.test(subtype);
}

/** True for something that can be a room: an object with a `region_id` and a `type`. */
function isRoom(region: unknown): region is MapRegion {
    const { region_id: id, type } = (region ?? {}) as MapRegion;

    return id !== undefined && id !== null && type !== undefined && type !== null;
}

/** The minimum a saved map needs for this module: the rooms (regions) it holds. */
export type MapWithRegions = Pick<SavedMap, 'regions'>;

/**
 * Keep only the selected rooms that still exist on the active map.
 *
 * A map update must not clear the user's selection: the room switches in the Home app would still show "on".
 * Only rooms that are gone from the map are dropped. The order of the selection is kept, because it is the cleaning order.
 *
 * @param activeRooms - The selected room keys, in the order they were switched on
 * @param maps - The saved maps
 * @param activeMap - The index of the active map
 *
 * @returns A new list with the rooms that still exist
 */
export function keepKnownRooms(activeRooms: string[], maps: MapWithRegions[], activeMap: number | undefined): string[] {
    const map = activeMap === undefined ? undefined : maps[activeMap];

    if (!map) {
        return [];
    }
    const known = new Set(map.regions.map(region => roomKey(region.region_id, region.type)));

    return activeRooms.filter(key => known.has(key));
}

/**
 * Add what a mission tells us about a map to the saved maps.
 *
 * The robot does not list its rooms. The plugin learns them from `lastCommand`, the last mission that was started,
 * which holds the map id (`pmap_id`), its version and the rooms of that mission. This function merges one such
 * mission into the saved maps:
 * - a map that is not saved yet is added;
 * - for a saved map, the version is updated, a known room (same `region_id` and `type`) is replaced, and a new room is added;
 * - a room that comes without `parameters` keeps the parameters it had before.
 *
 * The input is not changed.
 *
 * @param maps - The saved maps, or `undefined` when none is saved yet
 * @param lastCommand - The `lastCommand` of the robot state; it must have a `pmap_id`
 *
 * @returns The new list of saved maps
 */
export function mergeMapUpdate(maps: SavedMap[] | undefined, lastCommand: LastCommand): SavedMap[] {
    const saved = maps ?? [];
    // A robot (or a broken message) can send entries that are not rooms. They would become switches called "undefined".
    const regions = (Array.isArray(lastCommand.regions) ? lastCommand.regions : []).filter(isRoom);
    const mapIndex = saved.findIndex(map => map.pmap_id === lastCommand.pmap_id);

    if (mapIndex === -1) {
        return [...saved, { pmap_id: lastCommand.pmap_id as string, user_pmapv_id: lastCommand.user_pmapv_id as string, regions: [...regions] }];
    }

    const known = saved[mapIndex];
    const mergedRegions = [...known.regions];

    for (const region of regions) {
        const regionIndex = mergedRegions.findIndex(old => old.region_id === region.region_id && old.type === region.type);

        if (regionIndex === -1) {
            mergedRegions.push(region);
        } else {
            const old = mergedRegions[regionIndex];

            mergedRegions[regionIndex] = old.parameters && !region.parameters ? { ...region, parameters: old.parameters } : region;
        }
    }

    const merged: SavedMap = { ...known, user_pmapv_id: lastCommand.user_pmapv_id ?? known.user_pmapv_id, regions: mergedRegions };

    return saved.map((map, index) => (index === mapIndex ? merged : map));
}

/** One map version that `refreshMapVersions` changed. */
export interface MapVersionChange {
    pmapId: string;
    from: string;
    to: string;
}

/**
 * Copy the current map versions from the robot into the saved maps.
 *
 * The robot lists its maps as `pmaps: [{ "<pmap_id>": "<user_pmapv_id>" }]`. A mission for a room must carry the
 * newest `user_pmapv_id`; the robot refuses it with error 32 otherwise. The version changes whenever the map is
 * edited or a whole-home clean runs (issue #39), so reading it from every state message keeps the saved one fresh.
 *
 * @param maps - The saved maps. Changed in place, because they are the accessory's saved context.
 * @param pmaps - The `pmaps` field of the robot state, when the robot reports one
 *
 * @returns The versions that were updated, for logging
 */
export function refreshMapVersions(maps: SavedMap[] | undefined, pmaps: Record<string, string>[] | undefined): MapVersionChange[] {
    const changes: MapVersionChange[] = [];

    if (!maps || !Array.isArray(pmaps)) {
        return changes;
    }

    for (const entry of pmaps) {
        for (const [pmapId, version] of Object.entries(entry)) {
            const map = maps.find(saved => saved.pmap_id === pmapId);

            if (map && map.user_pmapv_id !== version) {
                changes.push({ pmapId, from: map.user_pmapv_id, to: version });
                map.user_pmapv_id = version;
            }
        }
    }

    return changes;
}
