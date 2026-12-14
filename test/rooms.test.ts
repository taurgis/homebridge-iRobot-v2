import { describe, expect, it } from 'vitest';
import { roomKey, setRoomActive } from '../src/rooms';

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
