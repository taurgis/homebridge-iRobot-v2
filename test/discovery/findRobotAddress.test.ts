import dgram from 'node:dgram';
import { afterEach, describe, expect, it } from 'vitest';
import { findRobotAddress } from '../../src/discovery/findRobotAddress';

const sockets: dgram.Socket[] = [];

/** A fake robot: a UDP socket on localhost that answers `irobotmcs` with the given texts. */
async function fakeRobot(answers: string[]): Promise<{ port: number, questions: string[] }> {
    const socket = dgram.createSocket('udp4');
    const questions: string[] = [];

    sockets.push(socket);
    socket.on('message', (message, remote) => {
        questions.push(message.toString());
        answers.forEach(answer => socket.send(Buffer.from(answer), remote.port, remote.address));
    });
    await new Promise<void>(resolve => socket.bind(0, '127.0.0.1', resolve));

    return { port: socket.address().port, questions };
}

const options = (port: number) => ({ address: '127.0.0.1', port, attempts: 1, waitMs: 300 });

describe('findRobotAddress', () => {
    afterEach(() => {
        sockets.splice(0).forEach(socket => socket.close());
    });

    it('asks with irobotmcs and returns the answer of the robot with this blid', async () => {
        const { port, questions } = await fakeRobot([JSON.stringify({ ip: '10.0.0.5', hostname: 'Roomba-abc', sku: 'i715020' })]);

        const found = await findRobotAddress('abc', options(port));

        expect(questions).toEqual(['irobotmcs']);
        expect(found).toMatchObject({ ip: '10.0.0.5', sku: 'i715020' });
    });

    it('also knows the iRobot- host name', async () => {
        const { port } = await fakeRobot([JSON.stringify({ ip: '10.0.0.6', hostname: 'iRobot-abc' })]);

        expect(await findRobotAddress('abc', options(port))).toMatchObject({ ip: '10.0.0.6' });
    });

    it('ignores answers of other robots and of things that are not JSON', async () => {
        const { port } = await fakeRobot([
            'hello',
            JSON.stringify({ ip: '10.0.0.7', hostname: 'Roomba-other' }),
            JSON.stringify({ ip: '10.0.0.5', hostname: 'Roomba-abc' }),
        ]);

        expect(await findRobotAddress('abc', options(port))).toMatchObject({ ip: '10.0.0.5' });
    });

    it('gives undefined when the robot does not answer, after all attempts', async () => {
        const { port, questions } = await fakeRobot([]);

        expect(await findRobotAddress('abc', { ...options(port), attempts: 2, waitMs: 100 })).toBeUndefined();
        expect(questions).toHaveLength(2);
    });
});
