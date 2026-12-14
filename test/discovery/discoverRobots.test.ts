import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger, PlatformConfig } from 'homebridge';

const mocks = vi.hoisted(() => ({ login: vi.fn(), find: vi.fn() }));

vi.mock('../../src/discovery/cloudLogin', async (importOriginal) => ({ ...(await importOriginal<object>()), loginToIRobotCloud: mocks.login }));
vi.mock('../../src/discovery/findRobotAddress', () => ({ findRobotAddress: mocks.find }));

import { resolveConfig } from '../../src/config';
import { CloudLoginError } from '../../src/discovery/cloudLogin';
import { discoverRobots } from '../../src/discovery/discoverRobots';

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;
const robot = { name: 'Roomba', blid: 'abc', password: 'pw', autoConfig: true };

const answer = (sku: string) => ({ ip: '10.0.0.5', sku, hostname: 'Roomba-abc' });
const manual = (roombas: object[]) => resolveConfig({ manualDiscovery: true, roombas } as unknown as PlatformConfig);
const cloud = () => resolveConfig({ name: 'iRobot', email: 'me@example.com', password: 'cloud-pw' });
const logged = () => JSON.stringify(['debug', 'info', 'warn', 'error'].map(level => (log[level as 'info'] as ReturnType<typeof vi.fn>).mock.calls));

describe('discoverRobots', () => {
    beforeEach(() => vi.clearAllMocks());

    it.each([
        ['j755020', 'j7', true],
        ['i715020', 'i7', true],
        ['i215020', 'i2', false],
        ['s955020', 's9', true],
        ['R980040', '980', false],
    ])('resolves model and room support for sku %s', async (sku, model, multiRoom) => {
        mocks.find.mockResolvedValue(answer(sku));

        const [result] = await discoverRobots(manual([{ ...robot }]), log);

        expect(result.ip).toBe('10.0.0.5');
        expect(result.model).toBe(model);
        expect(result.multiRoom).toBe(multiRoom);
    });

    it('uses the capabilities the robot reports', async () => {
        mocks.find.mockResolvedValue({ ...answer('i215020'), cap: { maps: 1 } });

        const [result] = await discoverRobots(manual([{ ...robot }]), log);

        expect(result.multiRoom).toBe(true);
    });

    it('skips robots with missing credentials', async () => {
        expect(await discoverRobots(manual([{ name: 'Roomba', autoConfig: true }]), log)).toEqual([]);
        expect(mocks.find).not.toHaveBeenCalled();
    });

    it('keeps only the first entry when two robots share a blid, because they would fight over the one connection', async () => {
        mocks.find.mockResolvedValue(answer('i715020'));

        const robots = await discoverRobots(manual([{ ...robot }, { ...robot, name: 'Copy' }]), log);

        expect(robots.map(r => r.name)).toEqual(['Roomba']);
        expect(log.error).toHaveBeenCalledWith('Skipping roomba:', 'Copy', expect.stringContaining('same blid'));
        expect(mocks.find).toHaveBeenCalledOnce();
    });

    it('drops unreachable robots', async () => {
        mocks.find.mockResolvedValue(undefined);

        expect(await discoverRobots(manual([{ ...robot }]), log)).toEqual([]);
        expect(log.warn).toHaveBeenCalled();
    });

    it('does not change the robots in the config', async () => {
        mocks.find.mockResolvedValue(answer('i715020'));
        const config = manual([{ ...robot }]);

        await discoverRobots(config, log);

        expect(config.roombas[0]).not.toHaveProperty('ip');
    });

    it('uses the address and model from the config when autoConfig is off', async () => {
        const [result] = await discoverRobots(manual([{ ...robot, autoConfig: false, ip: '10.0.0.9', model: 'i7', multiRoom: true }]), log);

        expect(mocks.find).not.toHaveBeenCalled();
        expect(result.ip).toBe('10.0.0.9');
        expect(result.multiRoom).toBe(true);
    });

    it('still looks the robot up when autoConfig is off but the address is missing', async () => {
        mocks.find.mockResolvedValue(answer('i715020'));

        const [result] = await discoverRobots(manual([{ ...robot, autoConfig: false }]), log);

        expect(mocks.find).toHaveBeenCalled();
        expect(result.ip).toBe('10.0.0.5');
    });

    it('looks up all robots at the same time and keeps their order', async () => {
        mocks.find.mockResolvedValue(answer('i715020'));

        const pending = discoverRobots(manual([{ ...robot, name: 'A', blid: 'a' }, { ...robot, name: 'B', blid: 'b' }]), log);

        // Both lookups are already started while neither has answered yet.
        expect(mocks.find).toHaveBeenCalledTimes(2);
        expect((await pending).map(r => r.name)).toEqual(['A', 'B']);
    });

    describe('with the iRobot cloud', () => {
        it('logs in with the account and looks up the robots', async () => {
            mocks.login.mockResolvedValue([{ name: 'Roomba', blid: 'abc', password: 'secret-pw' }]);
            mocks.find.mockResolvedValue(answer('i715020'));

            const robots = await discoverRobots(cloud(), log);

            expect(mocks.login).toHaveBeenCalledWith('me@example.com', 'cloud-pw');
            expect(robots).toHaveLength(1);
            expect(robots[0].model).toBe('i7');
        });

        it('does not log the passwords or the account', async () => {
            mocks.login.mockResolvedValue([{ name: 'Roomba', blid: 'abc', password: 'secret-pw' }]);
            mocks.find.mockResolvedValue(answer('i715020'));

            await discoverRobots(cloud(), log);

            expect(logged()).not.toContain('secret-pw');
            expect(logged()).not.toContain('cloud-pw');
        });

        it('shows why the login failed and continues without robots', async () => {
            mocks.login.mockRejectedValue(new CloudLoginError('Authentication error. Check your credentials.'));

            expect(await discoverRobots(cloud(), log)).toEqual([]);
            expect((log.error as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')).toContain('Authentication error');
        });

        it('does not show the text of unexpected errors, because it could hold secrets', async () => {
            mocks.login.mockRejectedValue(new Error('boom with cloud-pw inside'));

            expect(await discoverRobots(cloud(), log)).toEqual([]);
            expect(logged()).not.toContain('cloud-pw');
            expect(log.error).toHaveBeenCalled();
        });
    });
});
