import { Accessory, Characteristic, Service, uuid } from '@homebridge/hap-nodejs';
import { describe, expect, it, vi } from 'vitest';
import { RoomSwitches } from '../../src/accessory/roomSwitches';
import { createRobotLog } from '../../src/accessory/robotLog';
import { fakeLog } from '../helpers/accessoryHarness';

const regions = [{ region_id: '1', type: 'zid' }, { region_id: '2', type: 'rid' }];

function setup(mapRegions = regions) {
    const accessory = Object.assign(new Accessory('Roomba', uuid.generate('MOCKBLID0001')), { context: {} as Record<string, unknown> });
    const setRoomMode = vi.fn();
    const platform = { Service, Characteristic };
    const switches = new RoomSwitches(platform as never, accessory as never, createRobotLog(fakeLog() as never, 'Roomba'), setRoomMode);

    accessory.context.maps = [{ pmap_id: 'A', user_pmapv_id: 'v1', regions: mapRegions }];

    return {
        accessory,
        switches,
        setRoomMode,
        roomSwitches: () => accessory.services.filter(s => s.UUID === Service.Switch.UUID),
    };
}

describe('room switches', () => {
    it('finds a switch by subtype and does not add a second one when the map is updated again', () => {
        const { switches, roomSwitches } = setup();

        switches.update();
        switches.update();

        expect(roomSwitches().map(s => s.subtype)).toEqual(['0:1:zid', '0:2:rid']);
    });

    it('keeps the HomeKit change listener, so other devices still see a switch change (no removeAllListeners)', () => {
        const { switches, roomSwitches } = setup();

        switches.update();
        const on = roomSwitches()[0].getCharacteristic(Characteristic.On);
        const before = on.listenerCount('change');

        switches.update();

        expect(before).toBeGreaterThan(0);
        expect(on.listenerCount('change')).toBe(before);
    });

    it('selects rooms in order, switches room mode on and off, and reads the selection back', async () => {
        const { accessory, switches, setRoomMode, roomSwitches } = setup();

        switches.update();
        const [zone, room] = roomSwitches().map(s => s.getCharacteristic(Characteristic.On));

        await room.handleSetRequest(true);
        await zone.handleSetRequest(true);
        expect(accessory.context.activeRooms).toEqual(['2:rid', '1:zid']);
        expect(accessory.context.activeMap).toBe(0);
        expect(setRoomMode).toHaveBeenLastCalledWith(true);
        expect(await room.handleGetRequest()).toBe(true);

        await room.handleSetRequest(false);
        await zone.handleSetRequest(false);
        expect(accessory.context.activeRooms).toEqual([]);
        expect(setRoomMode).toHaveBeenLastCalledWith(false);
    });

    it('keeps the selected rooms when the map is updated', () => {
        const { accessory, switches, setRoomMode } = setup();

        accessory.context.activeMap = 0;
        accessory.context.activeRooms = ['2:rid'];
        switches.update();

        expect(accessory.context.activeRooms).toEqual(['2:rid']);
        expect(setRoomMode).not.toHaveBeenCalled();
    });

    it('removes the switch of a room that left the map, and drops it from the selection', () => {
        const { accessory, switches, setRoomMode, roomSwitches } = setup();

        switches.update();
        accessory.context.activeMap = 0;
        accessory.context.activeRooms = ['2:rid'];
        accessory.context.maps = [{ pmap_id: 'A', user_pmapv_id: 'v2', regions: [regions[0]] }];
        switches.update();

        expect(roomSwitches().map(s => s.subtype)).toEqual(['0:1:zid']);
        expect(accessory.context.activeRooms).toEqual([]);
        expect(setRoomMode).toHaveBeenCalledWith(false);
    });

    it('does not remove services that are not room switches', () => {
        const { accessory, switches } = setup();

        accessory.addService(Service.Switch, 'Roomba', 'Main-Service');
        switches.update();
        accessory.context.maps = [{ pmap_id: 'A', user_pmapv_id: 'v1', regions: [] }];
        switches.update();

        expect(accessory.services.some(s => s.subtype === 'Main-Service')).toBe(true);
    });
});
