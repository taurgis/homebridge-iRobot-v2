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
