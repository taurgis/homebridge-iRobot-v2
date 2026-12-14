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

/** The minimum a saved map needs for this module: the rooms (regions) it holds. */
export interface MapWithRegions {
    regions: { region_id?: string, type?: string }[];
}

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
