import { describe, expect, it } from 'vitest';
import { roomKey, setRoomActive, isRoomSwitchSubtype, keepKnownRooms, roomSwitchSubtype } from '../src/rooms';

describe('room selection', () => {
    it('adds a room once', () => {
        const rooms: string[] = [];

        setRoomActive(rooms, roomKey('1', 'rid'), true);
        setRoomActive(rooms, roomKey('1', 'rid'), true);

        expect(rooms).toEqual(['1:rid']);
    });

    it('removes only the room that was switched off', () => {
        const rooms = ['1:rid', '2:rid', '3:rid'];

        setRoomActive(rooms, '2:rid', false);

        expect(rooms).toEqual(['1:rid', '3:rid']);
    });

    it('ignores switching off a room that was not selected', () => {
        const rooms = ['1:rid'];

        setRoomActive(rooms, '9:rid', false);

        expect(rooms).toEqual(['1:rid']);
    });
});

describe('room switch identity and selection', () => {
    const maps = [{ regions: [{ region_id: '1', type: 'zid' }, { region_id: '2', type: 'rid' }] }];

    it('builds a subtype and recognises it', () => {
        expect(roomSwitchSubtype(0, '2', 'rid')).toBe('0:2:rid');
        expect(isRoomSwitchSubtype('0:2:rid')).toBe(true);
        expect(isRoomSwitchSubtype('Main-Service')).toBe(false);
        expect(isRoomSwitchSubtype('Battery-Service')).toBe(false);
        expect(isRoomSwitchSubtype(undefined)).toBe(false);
    });

    it('keeps the selected rooms that are still on the map, in order', () => {
        expect(keepKnownRooms(['2:rid', '1:zid'], maps, 0)).toEqual(['2:rid', '1:zid']);
        expect(keepKnownRooms(['2:rid', '9:rid'], maps, 0)).toEqual(['2:rid']);
        expect(keepKnownRooms(['2:rid'], maps, 3)).toEqual([]);
        expect(keepKnownRooms(['2:rid'], maps, undefined)).toEqual([]);
    });
});
