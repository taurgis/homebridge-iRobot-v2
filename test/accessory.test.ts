import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const created = vi.hoisted(() => ({ clients: [] as unknown[], options: [] as unknown[] }));

vi.mock('@karlvr/dorita980', async () => {
    const { EventEmitter: Emitter } = await import('node:events');

    class Local extends Emitter {
        end = vi.fn();

        constructor(...args: unknown[]) {
            super();
            created.options.push(args[4]);
            created.clients.push(this);
        }
    }

    return { default: { Local } };
});

import { Accessory, Characteristic, Service, uuid } from 'hap-nodejs';
import { getBinSensors, initialCipherIndex, iRobotPlatformAccessory } from '../src/platformAccessory';

type Internals = {
    configureRoomba(): Promise<void>;
    set(value: unknown): Promise<void>;
    startCleaning(): Promise<void>;
    updatePlatformAccessoryInternalState(data: object): void;
    getMainService(): unknown;
    removeCachedSlider(): void;
    findOrAddService(type: unknown, name: string, subtype: string): { displayName: string };
};

const proto = iRobotPlatformAccessory.prototype as unknown as Internals;

function fakeLog() {
    return { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
}

function fakeAccessory(overrides: Record<string, unknown> = {}) {
    const log = fakeLog();
    const roomba = {
        clean: vi.fn().mockResolvedValue({}),
        resume: vi.fn().mockResolvedValue({}),
        cleanRoom: vi.fn().mockResolvedValue({}),
        pause: vi.fn().mockResolvedValue({}),
        stop: vi.fn().mockResolvedValue({}),
        dock: vi.fn().mockResolvedValue({}),
        find: vi.fn().mockResolvedValue({}),
    };
    const self = {
        platform: { config: {}, log },
        device: { name: 'Roomba', blid: 'MOCKBLID0001', password: 'mock-password', ip: '127.0.0.1', info: { sku: 'i715020' }, multiRoom: false },
        accessory: { context: { connected: true } as Record<string, unknown> },
        starting: false,
        roomByRoom: false,
        cipherIndex: 0,
        roomba,
        batteryStatus: { low: false, percent: 50, charging: true },
        startCleaning: proto.startCleaning,
        updateRoombaState: vi.fn(),
        ...overrides,
    };

    return { self, log, roomba };
}

describe('cipher choice', () => {
    it('starts j series robots on the second cipher and others on the first', () => {
        expect(initialCipherIndex({ model: 'j7', info: { sku: 'j715020' } })).toBe(1);
        expect(initialCipherIndex({ model: 'i7', info: { sku: 'i715020' } })).toBe(0);
        expect(initialCipherIndex({ model: 'j9' })).toBe(1);
    });

    it('does not set the process-wide ROBOT_CIPHERS variable, which would force the cipher on every robot', async () => {
        delete process.env.ROBOT_CIPHERS;
        created.options.length = 0;

        const { self } = fakeAccessory({ cipherIndex: 1, device: { name: 'J', blid: 'B', password: 'p', ip: '1.2.3.4', info: { sku: 'j715020' } } });

        await proto.configureRoomba.call(self);

        expect(process.env.ROBOT_CIPHERS).toBeUndefined();
        expect(created.options[0]).toEqual({ ciphers: 'TLS_AES_256_GCM_SHA384' });
    });
});

describe('connection state', () => {
    it('is connected after connect, and not while mqtt.js is only trying to reconnect', async () => {
        created.clients.length = 0;

        const { self } = fakeAccessory();

        self.accessory.context.connected = undefined;
        await proto.configureRoomba.call(self);

        const client = created.clients[0] as EventEmitter;

        client.emit('connect');
        expect(self.accessory.context.connected).toBe(true);
        client.emit('offline');
        expect(self.accessory.context.connected).toBe(false);
        client.emit('reconnect');
        expect(self.accessory.context.connected).toBe(false);
        client.emit('connect');
        expect(self.accessory.context.connected).toBe(true);
    });
});

describe('battery', () => {
    const state = (phase: string, batPct: number) => ({ cleanMissionStatus: { cycle: 'none', phase }, batPct, lastCommand: {} });

    function lowFor(config: object, phase: string, batPct: number) {
        const self = {
            platform: { config },
            batteryStatus: { low: false, percent: 0, charging: false },
            getHomekitActive: () => false,
            getEveInactive: () => true,
        };

        proto.updatePlatformAccessoryInternalState.call(self, state(phase, batPct));

        return self.batteryStatus;
    }

    it('warns about a low battery only while the robot is not charging', () => {
        expect(lowFor({}, 'run', 15).low).toBe(true);
        expect(lowFor({}, 'charge', 15).low).toBe(false);
        expect(lowFor({}, 'run', 80).low).toBe(false);
    });

    it('uses the lowBattery setting, and accepts 0 as "never warn"', () => {
        expect(lowFor({ lowBattery: 50 }, 'run', 40).low).toBe(true);
        expect(lowFor({ lowBattery: 0 }, 'run', 1).low).toBe(false);
    });
});

describe('starting a cleaning', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('cleans the whole home and allows the next start', async () => {
        const { self, roomba } = fakeAccessory();

        await proto.set.call(self, 1);
        await vi.runAllTimersAsync();

        expect(roomba.clean).toHaveBeenCalledOnce();
        expect(roomba.resume).toHaveBeenCalledOnce();
        expect(self.starting).toBe(false);
    });

    it('ignores a second start while one is waiting', async () => {
        const { self, roomba } = fakeAccessory();

        await proto.set.call(self, 1);
        await proto.set.call(self, 1);
        await vi.runAllTimersAsync();

        expect(roomba.clean).toHaveBeenCalledOnce();
    });

    it('allows a new start after the robot refused the first one', async () => {
        const { self, roomba, log } = fakeAccessory();

        roomba.clean.mockRejectedValueOnce(new Error('refused'));
        await proto.set.call(self, 1);
        await vi.runAllTimersAsync();

        expect(log.error).toHaveBeenCalled();
        expect(self.starting).toBe(false);

        await proto.set.call(self, 1);
        await vi.runAllTimersAsync();
        expect(roomba.clean).toHaveBeenCalledTimes(2);
    });

    it('cleans only the selected rooms, in the order they were switched on', async () => {
        const regions = [{ region_id: '1', type: 'zid' }, { region_id: '2', type: 'rid' }, { region_id: '3', type: 'rid' }];
        const { self, roomba } = fakeAccessory({ roomByRoom: true });

        self.accessory.context.maps = [{ pmap_id: 'A', user_pmapv_id: 'v1', regions }];
        self.accessory.context.activeMap = 0;
        self.accessory.context.activeRooms = ['3:rid', '1:zid'];

        await proto.set.call(self, 1);
        await vi.runAllTimersAsync();

        expect(roomba.cleanRoom).toHaveBeenCalledWith({ ordered: 1, pmap_id: 'A', user_pmapv_id: 'v1', regions: [regions[2], regions[0]] });
        expect(roomba.clean).not.toHaveBeenCalled();
    });

    it('does nothing but warn in room-by-room mode when no room is switched on', async () => {
        const { self, roomba, log } = fakeAccessory({ roomByRoom: true });

        await proto.set.call(self, 1);
        await vi.runAllTimersAsync();

        expect(roomba.cleanRoom).not.toHaveBeenCalled();
        expect(roomba.clean).not.toHaveBeenCalled();
        expect(log.warn).toHaveBeenCalled();
        expect(self.starting).toBe(false);
    });
});

describe('turning off', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('runs the first command at once and the second after 5 seconds', async () => {
        const { self, roomba } = fakeAccessory();

        await proto.set.call(self, 0);
        expect(roomba.pause).toHaveBeenCalledOnce();
        expect(roomba.dock).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(4999);
        expect(roomba.dock).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(roomba.dock).toHaveBeenCalledOnce();
    });

    it('sends no second command for an offAction that ends in none', async () => {
        const { self, roomba } = fakeAccessory();

        self.platform.config = { offAction: 'stop:none' };
        await proto.set.call(self, 0);
        await vi.runAllTimersAsync();

        expect(roomba.stop).toHaveBeenCalledOnce();
        expect(roomba.dock).not.toHaveBeenCalled();
        expect(roomba.find).not.toHaveBeenCalled();
    });

    it('sends nothing while the robot is disconnected', async () => {
        const { self, roomba } = fakeAccessory();

        self.accessory.context.connected = false;
        await proto.set.call(self, 0);
        await proto.set.call(self, 1);
        await vi.runAllTimersAsync();

        expect(roomba.pause).not.toHaveBeenCalled();
        expect(roomba.clean).not.toHaveBeenCalled();
    });
});

describe('bin sensors', () => {
    it('falls back to the schema defaults when the settings are missing', () => {
        expect(getBinSensors(false, {})).toEqual(['filter', 'contact']);
        expect(getBinSensors(true, {})).toEqual([]);
    });

    it('follows the settings', () => {
        expect(getBinSensors(false, { bin: 'motion' })).toEqual(['motion']);
        expect(getBinSensors(false, { bin: 'none' })).toEqual(['none']);
        expect(getBinSensors(true, { ignoreMultiRoomBin: false, bin: 'contact:motion' })).toEqual(['contact', 'motion']);
    });
});

describe('cached services', () => {
    function accessoryFor(name: string, config: object = {}, cached?: Accessory) {
        const accessory = cached ?? new Accessory('Roomba', uuid.generate('MOCKBLID0001'));
        const self = {
            platform: { config, Service, Characteristic },
            accessory,
            device: { name },
            isSwitch: (config as { accessoryType?: string }).accessoryType === 'switch',
            findOrAddService: proto.findOrAddService,
        };

        return { accessory, self };
    }

    it('keeps the same service when the robot is renamed in the iRobot app, instead of adding a duplicate', () => {
        const first = accessoryFor('Old name');
        const service = proto.findOrAddService.call(first.self, Service.Battery, "Old name's Battery", 'Battery-Service');
        const second = accessoryFor('New name', {}, first.accessory);
        const again = proto.findOrAddService.call(second.self, Service.Battery, "New name's Battery", 'Battery-Service');

        expect(again).toBe(service);
        expect(again.displayName).toBe("New name's Battery");
        expect(first.accessory.services.filter(s => s.UUID === Service.Battery.UUID)).toHaveLength(1);
    });

    it('replaces the main service when accessoryType changes, also after a rename', () => {
        const fan = accessoryFor('Old name');
        const main = (self: object) => proto.getMainService.call(self) as { UUID: string, displayName: string };

        expect(main(fan.self).UUID).toBe(Service.Fanv2.UUID);

        const asSwitch = accessoryFor('New name', { accessoryType: 'switch' }, fan.accessory);
        const service = main(asSwitch.self);

        expect(service.UUID).toBe(Service.Switch.UUID);
        expect(fan.accessory.services.filter(s => s.subtype === 'Main-Service')).toHaveLength(1);
    });

    it('removes a cached cleaning power slider once fanSpeed is turned off', () => {
        const { accessory, self } = accessoryFor('Roomba', { fanSpeed: false });
        const service = accessory.addService(Service.Fanv2, 'Roomba', 'Main-Service');

        service.getCharacteristic(Characteristic.RotationSpeed);
        Object.assign(self, { service });

        proto.removeCachedSlider.call(self);
        expect(service.testCharacteristic(Characteristic.RotationSpeed)).toBe(false);
    });

    it('keeps the slider when fanSpeed is on or missing', () => {
        const { accessory, self } = accessoryFor('Roomba', {});
        const service = accessory.addService(Service.Fanv2, 'Roomba', 'Main-Service');

        service.getCharacteristic(Characteristic.RotationSpeed);
        Object.assign(self, { service });

        proto.removeCachedSlider.call(self);
        expect(service.testCharacteristic(Characteristic.RotationSpeed)).toBe(true);
    });
});
