import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, Logger, PlatformAccessory, PlatformConfig } from 'homebridge';

const mocks = vi.hoisted(() => ({
    getRoombas: vi.fn(),
    accessories: [] as { device: { name: string } }[],
    failFor: '' as string,
}));

vi.mock('../src/discovery/discoverRobots', () => ({ discoverRobots: mocks.getRoombas }));
vi.mock('../src/accessory/roombaAccessory', () => ({
    RoombaAccessory: class {
        constructor(_platform: unknown, _accessory: unknown, device: { name: string }) {
            if (device.name === mocks.failFor) {
                throw new Error('boom');
            }
            mocks.accessories.push({ device });
        }
    },
}));

import { RoombaPlatform } from '../src/platform';

function setup(config: object) {
    const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
    const api = {
        hap: { Service: {}, Characteristic: {}, uuid: { generate: (blid: string) => `uuid-${blid}` } },
        on: vi.fn(),
        registerPlatformAccessories: vi.fn(),
        unregisterPlatformAccessories: vi.fn(),
        updatePlatformAccessories: vi.fn(),
        platformAccessory: class {
            context: Record<string, unknown> = {};
            constructor(public displayName: string, public UUID: string) {}
        },
    };
    const platform = new RoombaPlatform(log as unknown as Logger, config as PlatformConfig, api as unknown as API);

    return { platform, log, api };
}

const robot = (name: string, blid = name) => ({ name, blid, password: 'pw', ip: '10.0.0.1', model: 'i7', multiRoom: true, info: { sw: '1' } });

describe('platform', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.accessories.length = 0;
        mocks.failFor = '';
    });

    it('stops with one warning when the cloud login has no e-mail or password', async () => {
        const { platform, log } = setup({ name: 'iRobot', email: '', password: 'pw' });

        await platform.discoverDevices();

        expect(log.warn).toHaveBeenCalledOnce();
        expect(mocks.getRoombas).not.toHaveBeenCalled();
    });

    it('does not need an e-mail or password with manual discovery', async () => {
        mocks.getRoombas.mockResolvedValue([]);
        await setup({ name: 'iRobot', manualDiscovery: true }).platform.discoverDevices();

        expect(mocks.getRoombas).toHaveBeenCalled();
    });

    it('registers a new robot under a uuid made from its blid', async () => {
        mocks.getRoombas.mockResolvedValue([robot('Kitchen', 'B1')]);
        const { platform, api } = setup({ name: 'iRobot', manualDiscovery: true });

        await platform.discoverDevices();

        const [, , [accessory]] = api.registerPlatformAccessories.mock.calls[0];

        expect(accessory.UUID).toBe('uuid-B1');
        expect(accessory.context.robot.name).toBe('Kitchen');
    });

    it('does not save the robot password in the accessory cache', async () => {
        mocks.getRoombas.mockResolvedValue([robot('Kitchen', 'B1')]);
        const { platform, api } = setup({ name: 'iRobot', manualDiscovery: true });

        await platform.discoverDevices();

        const [, , [accessory]] = api.registerPlatformAccessories.mock.calls[0];

        expect(JSON.stringify(accessory.context)).not.toContain('pw');
        expect(accessory.context.robot.ip).toBe('10.0.0.1');
        expect(accessory.context.robot.info.sw).toBe('1');
    });

    it('restores a cached accessory with the same uuid and refreshes its robot details', async () => {
        mocks.getRoombas.mockResolvedValue([robot('Kitchen', 'B1')]);
        const { platform, api } = setup({ name: 'iRobot', manualDiscovery: true, roombas: [robot('Kitchen', 'B1')] });
        const cached = { UUID: 'uuid-B1', displayName: 'Old name', context: { device: { ip: '10.0.0.99' } } };

        platform.configureAccessory(cached as unknown as PlatformAccessory);
        await platform.discoverDevices();

        expect(api.registerPlatformAccessories).not.toHaveBeenCalled();
        expect(cached.context.robot).toMatchObject({ ip: '10.0.0.1' });
        expect(cached.context).not.toHaveProperty('device'); // the old name is removed
        expect(api.updatePlatformAccessories).toHaveBeenCalledWith([cached]);
    });

    it('removes the cached accessory of a robot that is no longer in the manual config', async () => {
        mocks.getRoombas.mockResolvedValue([robot('Kitchen', 'B1')]);
        const { platform, api } = setup({ name: 'iRobot', manualDiscovery: true, roombas: [robot('Kitchen', 'B1')] });
        const kept = { UUID: 'uuid-B1', displayName: 'Kitchen', context: {} };
        const gone = { UUID: 'uuid-B2', displayName: 'Old robot', context: {} };

        platform.configureAccessory(kept as unknown as PlatformAccessory);
        platform.configureAccessory(gone as unknown as PlatformAccessory);
        await platform.discoverDevices();

        expect(api.unregisterPlatformAccessories).toHaveBeenCalledWith(expect.any(String), expect.any(String), [gone]);
    });

    it('keeps the accessory of a configured robot that is offline', async () => {
        mocks.getRoombas.mockResolvedValue([]);
        const { platform, api } = setup({ name: 'iRobot', manualDiscovery: true, roombas: [robot('Kitchen', 'B1')] });

        platform.configureAccessory({ UUID: 'uuid-B1', displayName: 'Kitchen', context: {} } as unknown as PlatformAccessory);
        await platform.discoverDevices();

        expect(api.unregisterPlatformAccessories).not.toHaveBeenCalled();
    });

    it('never removes accessories after a cloud login, which can fail', async () => {
        mocks.getRoombas.mockResolvedValue([]);
        const { platform, api } = setup({ name: 'iRobot', email: 'a@b.c', password: 'pw' });

        platform.configureAccessory({ UUID: 'uuid-B1', displayName: 'Kitchen', context: {} } as unknown as PlatformAccessory);
        await platform.discoverDevices();

        expect(api.unregisterPlatformAccessories).not.toHaveBeenCalled();
    });

    it('turns room support off for every robot with disableMultiRoom', async () => {
        const robots = [robot('A'), robot('B')];

        mocks.getRoombas.mockResolvedValue(robots);
        await setup({ name: 'iRobot', manualDiscovery: true, disableMultiRoom: true }).platform.discoverDevices();

        expect(robots.map(r => r.multiRoom)).toEqual([false, false]);
    });

    it('keeps setting up the other robots when one fails', async () => {
        mocks.getRoombas.mockResolvedValue([robot('A'), robot('Broken'), robot('C')]);
        mocks.failFor = 'Broken';
        const { platform, log } = setup({ name: 'iRobot', manualDiscovery: true });

        await platform.discoverDevices();

        expect(mocks.accessories.map(a => a.device.name)).toEqual(['A', 'C']);
        expect(log.error).toHaveBeenCalled();
    });
});
