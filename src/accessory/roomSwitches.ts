import type { PlatformAccessory } from 'homebridge';
import type { RoombaPlatform } from '../platform';
import { isRoomSwitchSubtype, keepKnownRooms, roomKey, roomSwitchName, roomSwitchSubtype, setRoomActive } from '../rooms';
import type { RoombaContext } from '../types/roombaContext';
import type { RobotLog } from './robotLog';
import { findOrAddService } from './serviceHelpers';

/**
 * The room switches of one robot: one HomeKit switch per room on the saved maps. See `specs/rooms.md`.
 */
export class RoomSwitches {
    /**
     * @param platform - The platform (for the HomeKit classes)
     * @param accessory - The accessory the switches belong to; the saved maps and the selection are in its context
     * @param log - The log of this robot
     * @param setRoomMode - Called to switch the robot between "everywhere" (`false`) and "room by room" (`true`)
     */
    constructor(
        private readonly platform: RoombaPlatform,
        private readonly accessory: PlatformAccessory<RoombaContext>,
        private readonly log: RobotLog,
        private readonly setRoomMode: (roomByRoom: boolean) => void,
    ) {}

    /**
     * Create, update and remove the room switches so they match the saved maps.
     *
     * Each switch is found by its subtype (see `roomSwitchSubtype`), never by name. Switches of rooms that are no longer on
     * any map are removed. The user's room selection is kept for rooms that still exist (see `keepKnownRooms`).
     */
    update(): void {
        const context = this.accessory.context;
        const maps = context.maps ?? [];
        const selectedBefore = context.activeRooms ?? [];
        const wantedSubtypes = new Set<string>();

        context.activeRooms = keepKnownRooms(selectedBefore, maps, context.activeMap);

        // Read the list when a handler runs, not now: it is the same list for as long as no map update replaces it.
        const selectedRooms = (): string[] => context.activeRooms ??= [];

        maps.forEach((map, index) => {
            for (const region of map.regions) {
                // Maps saved by an older version can hold entries that are not rooms.
                if (region?.region_id === undefined || region.type === undefined) {
                    continue;
                }

                const subtype = roomSwitchSubtype(index, region.region_id, region.type);
                const key = roomKey(region.region_id, region.type);

                wantedSubtypes.add(subtype);

                // `onSet` and `onGet` replace the handler of an earlier call. Do not call `removeAllListeners()`: HAP-NodeJS
                // keeps its own listener on the characteristic that sends changes to HomeKit.
                findOrAddService(this.platform, this.accessory, this.platform.Service.Switch, roomSwitchName(this.accessory.displayName, index, maps.length, region), subtype)
                    .getCharacteristic(this.platform.Characteristic.On)
                    .onSet((activate) => {
                        if (activate) {
                            context.activeMap = index;
                        }
                        setRoomActive(selectedRooms(), key, activate as boolean);
                        this.setRoomMode(selectedRooms().length > 0);

                        this.log.info(`${activate ? 'selecting' : 'unselecting'} room ${region.region_id} (${region.type}) of map ${index} (${map.pmap_id})`);
                    })
                    .onGet(() => context.activeMap === index && selectedRooms().includes(key));
            }
        });

        this.removeSwitchesOfMissingRooms(wantedSubtypes);

        // Every selected room is gone from the map: there is nothing left to clean room by room.
        if (selectedBefore.length > 0 && selectedRooms().length === 0) {
            this.setRoomMode(false);
        }
    }

    /** Remove every room switch, for a robot that is no longer treated as one with rooms (`disableMultiRoom`). */
    removeAll(): void {
        this.removeSwitchesOfMissingRooms(new Set());
        this.accessory.context.activeRooms = [];
    }

    private removeSwitchesOfMissingRooms(wantedSubtypes: Set<string>): void {
        for (const service of [...this.accessory.services]) {
            const isRoomSwitch = service.UUID === this.platform.Service.Switch.UUID && isRoomSwitchSubtype(service.subtype);

            if (isRoomSwitch && !wantedSubtypes.has(service.subtype!)) {
                this.log.info(`removing room switch ${service.displayName}: the room is no longer on a saved map`);
                this.accessory.removeService(service);
            }
        }
    }
}
