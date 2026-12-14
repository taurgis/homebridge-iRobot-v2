import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@karlvr/dorita980', async () => (await import('../helpers/mockDorita')).moduleMock);

import { RECONNECT_BACKOFF_STEPS_MS, RobotConnection } from '../../src/accessory/robotConnection';
import { created, resetCreated } from '../helpers/mockDorita';
import { defaultRobot, fakeLog } from '../helpers/accessoryHarness';

function connection(robot = defaultRobot) {
    const log = fakeLog();
    const onState = vi.fn();
    const connection = new RobotConnection(robot, log, onState);

    return { connection, log, onState };
}

describe('RobotConnection', () => {
    beforeEach(() => {
        resetCreated();
        vi.useFakeTimers();
    });
    afterEach(() => vi.useRealTimers());

    it('is connected after connect, and not while mqtt.js is only trying to reconnect', () => {
        const { connection: robot } = connection();

        robot.connect();
        const client = created.clients[0];

        expect(robot.isConnected).toBe(false);
        client.emit('connect');
        expect(robot.isConnected).toBe(true);
        client.emit('offline');
        expect(robot.isConnected).toBe(false);
        client.emit('reconnect');
        expect(robot.isConnected).toBe(false);
        client.emit('connect');
        expect(robot.isConnected).toBe(true);
        client.emit('close');
        expect(robot.isConnected).toBe(false);
    });

    it('passes the robot state on', () => {
        const { connection: robot, onState } = connection();

        robot.connect();
        created.clients[0].emit('state', { batPct: 50 });

        expect(onState).toHaveBeenCalledWith({ batPct: 50 });
    });

    it('does not set the process-wide ROBOT_CIPHERS variable, which would force the cipher on every robot', () => {
        delete process.env.ROBOT_CIPHERS;
        connection({ ...defaultRobot, info: { sku: 'j715020', sw: '1' } }).connection.connect();

        expect(process.env.ROBOT_CIPHERS).toBeUndefined();
        expect(created.args[0][4]).toEqual({ ciphers: 'TLS_AES_256_GCM_SHA384' });
    });

    it('tries the other cipher after a TLS error, and closes the old client without leaving listeners', () => {
        const { connection: robot } = connection();

        robot.connect();
        const first = created.clients[0];

        first.emit('error', new Error('TLS alert'));

        expect(created.clients).toHaveLength(2);
        expect(created.args[1][4]).toEqual({ ciphers: 'TLS_AES_256_GCM_SHA384' });
        expect(first.end).toHaveBeenCalledOnce();
        expect(first.listenerCount('connect')).toBe(0);
        expect(first.listenerCount('state')).toBe(0);
        // A late error from the closing client must not crash Homebridge.
        expect(() => first.emit('error', new Error('late'))).not.toThrow();
    });

    it('does not rotate past the last cipher', () => {
        const { connection: robot } = connection();

        robot.connect();
        created.clients[0].emit('error', new Error('TLS alert'));
        created.clients[1].emit('error', new Error('TLS alert'));

        expect(created.clients).toHaveLength(2);
    });

    it('stops after a reconnect storm, retries once after five minutes, and never leaves two clients', () => {
        const { connection: robot, log } = connection();

        robot.connect();
        const first = created.clients[0];

        for (let i = 0; i < 6; i++) {
            first.emit('reconnect');
        }

        expect(log.error).toHaveBeenCalled();
        expect(first.end).toHaveBeenCalledOnce();
        expect(created.clients).toHaveLength(1);

        vi.advanceTimersByTime(RECONNECT_BACKOFF_STEPS_MS[0] - 1);
        expect(created.clients).toHaveLength(1);
        vi.advanceTimersByTime(1);
        expect(created.clients).toHaveLength(2);
    });

    it('waits longer after every storm in a row and starts over once a connection works', () => {
        const { connection: robot } = connection();
        const storm = (client: FakeClient) => {
            for (let i = 0; i < 6; i++) {
                client.emit('reconnect');
            }
        };

        robot.connect();
        let clientCount = 1;

        // Each storm waits for the next step, and the last step repeats.
        for (const wait of [...RECONNECT_BACKOFF_STEPS_MS, RECONNECT_BACKOFF_STEPS_MS[3]]) {
            storm(created.clients[clientCount - 1]);
            vi.advanceTimersByTime(wait - 1);
            expect(created.clients).toHaveLength(clientCount);
            vi.advanceTimersByTime(1);
            clientCount += 1;
            expect(created.clients).toHaveLength(clientCount);
        }

        // A working connection resets the steps: the next storm waits for the first step again.
        created.clients[clientCount - 1].emit('connect');
        storm(created.clients[clientCount - 1]);
        vi.advanceTimersByTime(RECONNECT_BACKOFF_STEPS_MS[0]);
        expect(created.clients).toHaveLength(clientCount + 1);
    });

    it('does not count reconnects that are spread out', () => {
        const { connection: robot } = connection();

        robot.connect();
        for (let i = 0; i < 8; i++) {
            created.clients[0].emit('reconnect');
            vi.advanceTimersByTime(10_000);
        }

        expect(created.clients[0].end).not.toHaveBeenCalled();
    });

    it('disconnect ends the client even when not connected, and cancels a planned retry', () => {
        const { connection: robot } = connection();

        robot.connect();
        for (let i = 0; i < 6; i++) {
            created.clients[0].emit('reconnect');
        }
        robot.disconnect();
        vi.advanceTimersByTime(RECONNECT_BACKOFF_STEPS_MS[3] * 2);

        expect(created.clients).toHaveLength(1);

        const { connection: other } = connection();

        other.connect();
        const client = created.clients[1];

        other.disconnect();
        expect(client.end).toHaveBeenCalledOnce();
        expect(other.isConnected).toBe(false);
    });

    it('refuses to hand out commands before connect', () => {
        expect(() => connection().connection.commands).toThrow();
    });
});
