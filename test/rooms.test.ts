import { describe, expect, it } from 'vitest';
import { roomKey, setRoomActive, isRoomSwitchSubtype, keepKnownRooms, mergeMapUpdate, refreshMapVersions, roomSwitchName, roomSwitchSubtype } from '../src/rooms';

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

describe('merging a mission into the saved maps', () => {
    const saved = [{ pmap_id: 'A', user_pmapv_id: 'v1', regions: [{ region_id: '1', type: 'rid', parameters: { noAutoPasses: true } }] }];

    it('saves the first map', () => {
        const maps = mergeMapUpdate(undefined, { pmap_id: 'A', user_pmapv_id: 'v1', regions: [{ region_id: '1', type: 'rid' }] });

        expect(maps).toEqual([{ pmap_id: 'A', user_pmapv_id: 'v1', regions: [{ region_id: '1', type: 'rid' }] }]);
    });

    it('adds a map that is not saved yet and keeps the others', () => {
        const maps = mergeMapUpdate(saved, { pmap_id: 'B', user_pmapv_id: 'w1', regions: [{ region_id: '5', type: 'zid' }] });

        expect(maps.map(map => map.pmap_id)).toEqual(['A', 'B']);
    });

    it('updates the version, adds new rooms and keeps old parameters', () => {
        const maps = mergeMapUpdate(saved, { pmap_id: 'A', user_pmapv_id: 'v2', regions: [{ region_id: '1', type: 'rid' }, { region_id: '2', type: 'rid' }] });

        expect(maps[0].user_pmapv_id).toBe('v2');
        expect(maps[0].regions).toEqual([{ region_id: '1', type: 'rid', parameters: { noAutoPasses: true } }, { region_id: '2', type: 'rid' }]);
    });

    it('replaces the parameters of a room when the new mission has some', () => {
        const maps = mergeMapUpdate(saved, { pmap_id: 'A', user_pmapv_id: 'v1', regions: [{ region_id: '1', type: 'rid', parameters: { twoPass: true } }] });

        expect(maps[0].regions[0].parameters).toEqual({ twoPass: true });
    });

    it('tells a room from a zone with the same id', () => {
        const maps = mergeMapUpdate(saved, { pmap_id: 'A', user_pmapv_id: 'v1', regions: [{ region_id: '1', type: 'zid' }] });

        expect(maps[0].regions).toHaveLength(2);
    });

    it('does not change the saved maps it is given', () => {
        const before = JSON.stringify(saved);

        mergeMapUpdate(saved, { pmap_id: 'A', user_pmapv_id: 'v2', regions: [{ region_id: '9', type: 'rid' }] });
        expect(JSON.stringify(saved)).toBe(before);
    });
});

describe('refreshing map versions (issue #39)', () => {
    it('updates a stale user_pmapv_id from the robot state and reports the change', () => {
        const maps = [{ pmap_id: 'A', user_pmapv_id: 'v1', regions: [] }];
        const changes = refreshMapVersions(maps, [{ A: 'v2' }, { UNKNOWN: 'v9' }]);

        expect(maps).toEqual([{ pmap_id: 'A', user_pmapv_id: 'v2', regions: [] }]);
        expect(changes).toEqual([{ pmapId: 'A', from: 'v1', to: 'v2' }]);
    });

    it('reports nothing when the version is current', () => {
        expect(refreshMapVersions([{ pmap_id: 'A', user_pmapv_id: 'v1', regions: [] }], [{ A: 'v1' }])).toEqual([]);
    });

    it('ignores robots without maps', () => {
        expect(refreshMapVersions(undefined, [{ A: 'v2' }])).toEqual([]);
        expect(refreshMapVersions([], undefined)).toEqual([]);
    });
});

describe('room switch names', () => {
    it('starts with the robot name and calls a room a room and a zone a zone', () => {
        expect(roomSwitchName('Roomba i7', 0, 1, { region_id: '3', type: 'rid' })).toBe('Roomba i7 Room 3');
        expect(roomSwitchName('Roomba i7', 0, 1, { region_id: '1', type: 'zid' })).toBe('Roomba i7 Zone 1');
    });

    it('adds the map number (from 1) only when there is more than one map', () => {
        expect(roomSwitchName('Roomba i7', 1, 2, { region_id: '3', type: 'rid' })).toBe('Roomba i7 Map 2 Room 3');
    });
});

describe('a mission with entries that are not rooms', () => {
    const mission = (regions: unknown) => ({ pmap_id: 'A', user_pmapv_id: 'v1', regions }) as never;

    it('leaves out entries without a region_id or type, and survives a list that is not a list', () => {
        const maps = mergeMapUpdate(undefined, mission([null, {}, { region_id: '2' }, { region_id: '1', type: 'rid' }, 'x']));

        expect(maps[0].regions).toEqual([{ region_id: '1', type: 'rid' }]);
        expect(mergeMapUpdate(undefined, mission('bad'))[0].regions).toEqual([]);
    });
});
