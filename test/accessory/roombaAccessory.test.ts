import { Characteristic, HAPStatus, Service } from '@homebridge/hap-nodejs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@karlvr/dorita980', async () => (await import('../helpers/mockDorita')).moduleMock);

import { created, resetCreated } from '../helpers/mockDorita';
import { createHarness, robotState } from '../helpers/accessoryHarness';

const Active = Characteristic.Active;
const regions = [{ region_id: '1', type: 'zid' }, { region_id: '2', type: 'rid' }, { region_id: '3', type: 'rid' }];

beforeEach(() => resetCreated());

describe('reading from HomeKit', () => {
    it('answers with the last robot state once connected, and with an error while disconnected', async () => {
        const h = createHarness();

        await expect(h.read(Service.Fanv2, Active)).rejects.toBe(HAPStatus.SERVICE_COMMUNICATION_FAILURE);

        h.connect();
        h.emitState(robotState({ cycle: 'clean', phase: 'run', batPct: 64 }));

        expect(await h.read(Service.Fanv2, Active)).toBe(Characteristic.Active.ACTIVE);
        expect(await h.read(Service.Fanv2, Characteristic.CurrentFanState)).toBe(Characteristic.CurrentFanState.BLOWING_AIR);
        expect(await h.read(Service.Battery, Characteristic.BatteryLevel)).toBe(64);
        expect(await h.read(Service.Battery, Characteristic.ChargingState)).toBe(Characteristic.ChargingState.NOT_CHARGING);

        h.client.emit('offline');
        await expect(h.read(Service.Battery, Characteristic.BatteryLevel)).rejects.toBeDefined();
    });

    it('shows a switch as a boolean', async () => {
        const h = createHarness({ accessoryType: 'switch' });

        h.connect();
        h.emitState(robotState({ cycle: 'clean', phase: 'run' }));

        expect(await h.read(Service.Switch, Characteristic.On)).toBe(true);
    });

    it('reports a full bin to the filter and contact sensors, and a low battery', async () => {
        const h = createHarness({ bin: 'filter:contact:motion' });

        h.connect();
        h.emitState(robotState({ phase: 'run', batPct: 5, bin: { full: true } }));

        expect(await h.read(Service.FilterMaintenance, Characteristic.FilterChangeIndication)).toBe(Characteristic.FilterChangeIndication.CHANGE_FILTER);
        expect(await h.read(Service.FilterMaintenance, Characteristic.FilterLifeLevel)).toBe(0);
        expect(await h.read(Service.ContactSensor, Characteristic.ContactSensorState)).toBe(Characteristic.ContactSensorState.CONTACT_NOT_DETECTED);
        expect(await h.read(Service.MotionSensor, Characteristic.MotionDetected, 'Motion-Bin')).toBe(true);
        expect(await h.read(Service.Battery, Characteristic.StatusLowBattery)).toBe(Characteristic.StatusLowBattery.BATTERY_LEVEL_LOW);
    });

    it('does not keep the connection state in the accessory context, which Homebridge saves to disk', () => {
        const h = createHarness();

        h.connect();
        expect(h.hapAccessory.context.connected).toBeUndefined();
    });
});

describe('starting a cleaning', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('cleans the whole home and allows the next start', async () => {
        const h = createHarness();

        h.connect();
        await h.write(Service.Fanv2, Active, 1);
        await vi.runAllTimersAsync();

        expect(h.client.clean).toHaveBeenCalledOnce();
        expect(h.client.resume).toHaveBeenCalledOnce();

        await h.write(Service.Fanv2, Active, 1);
        await vi.runAllTimersAsync();
        expect(h.client.clean).toHaveBeenCalledTimes(2);
    });

    it('ignores a second start while one is waiting', async () => {
        const h = createHarness();

        h.connect();
        await h.write(Service.Fanv2, Active, 1);
        await h.write(Service.Fanv2, Active, 1);
        await vi.runAllTimersAsync();

        expect(h.client.clean).toHaveBeenCalledOnce();
    });

    it('allows a new start after the robot refused the first one', async () => {
        const h = createHarness();

        h.connect();
        h.client.clean.mockRejectedValueOnce(new Error('refused'));
        await h.write(Service.Fanv2, Active, 1);
        await vi.runAllTimersAsync();
        expect(h.log.error).toHaveBeenCalled();

        await h.write(Service.Fanv2, Active, 1);
        await vi.runAllTimersAsync();
        expect(h.client.clean).toHaveBeenCalledTimes(2);
    });

    it('cleans only the selected rooms, in the order they were switched on', async () => {
        const h = createHarness({}, { multiRoom: true });

        h.hapAccessory.context.maps = [{ pmap_id: 'A', user_pmapv_id: 'v1', regions }];
        h.hapAccessory.context.activeMap = 0;
        h.hapAccessory.context.activeRooms = ['3:rid', '1:zid'];
        h.connect();
        await h.write(Service.Fanv2, Characteristic.TargetFanState, Characteristic.TargetFanState.MANUAL);

        await h.write(Service.Fanv2, Active, 1);
        await vi.runAllTimersAsync();

        expect(h.client.cleanRoom).toHaveBeenCalledWith({ ordered: 1, pmap_id: 'A', user_pmapv_id: 'v1', regions: [regions[2], regions[0]] });
        expect(h.client.clean).not.toHaveBeenCalled();
    });

    it('does nothing but warn in room-by-room mode when no room is switched on', async () => {
        const h = createHarness({}, { multiRoom: true });

        h.connect();
        await h.write(Service.Fanv2, Characteristic.TargetFanState, Characteristic.TargetFanState.MANUAL);
        await h.write(Service.Fanv2, Active, 1);
        await vi.runAllTimersAsync();

        expect(h.client.cleanRoom).not.toHaveBeenCalled();
        expect(h.client.clean).not.toHaveBeenCalled();
        expect(h.log.warn).toHaveBeenCalled();

        // The next start is allowed again.
        await h.write(Service.Fanv2, Characteristic.TargetFanState, Characteristic.TargetFanState.AUTO);
        await h.write(Service.Fanv2, Active, 1);
        await vi.runAllTimersAsync();
        expect(h.client.clean).toHaveBeenCalledOnce();
    });
});

describe('turning off', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('runs the first command at once and the second after 5 seconds', async () => {
        const h = createHarness();

        h.connect();
        await h.write(Service.Fanv2, Active, 0);
        expect(h.client.pause).toHaveBeenCalledOnce();
        expect(h.client.dock).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(4999);
        expect(h.client.dock).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(h.client.dock).toHaveBeenCalledOnce();
    });

    it('does not send the dock of an earlier "off" over a start that came within the 5 seconds', async () => {
        const h = createHarness();

        h.connect();
        await h.write(Service.Fanv2, Active, 0);
        await vi.advanceTimersByTimeAsync(2000);
        await h.write(Service.Fanv2, Active, 1);
        await vi.advanceTimersByTimeAsync(10_000);

        expect(h.client.clean).toHaveBeenCalledOnce();
        expect(h.client.dock).not.toHaveBeenCalled();
    });

    it('sends no second command for an offAction that ends in none', async () => {
        const h = createHarness({ offAction: 'stop:none' });

        h.connect();
        await h.write(Service.Fanv2, Active, 0);
        await vi.runAllTimersAsync();

        expect(h.client.stop).toHaveBeenCalledOnce();
        expect(h.client.dock).not.toHaveBeenCalled();
        expect(h.client.find).not.toHaveBeenCalled();
    });

    // Accepting the write would turn the tile on in the Home app while the robot never got the command.
    it('sends nothing while the robot is disconnected, and answers HomeKit with "no response"', async () => {
        const h = createHarness();

        await expect(h.write(Service.Fanv2, Active, 0)).rejects.toBe(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
        await expect(h.write(Service.Fanv2, Active, 1)).rejects.toBe(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
        await vi.runAllTimersAsync();

        expect(h.client.pause).not.toHaveBeenCalled();
        expect(h.client.clean).not.toHaveBeenCalled();
    });
});

describe('identify', () => {
    it('beeps the robot when HomeKit asks, and logs a failure instead of throwing', async () => {
        const h = createHarness();

        h.connect();
        h.hapAccessory.emit('identify' as never, true as never, (() => undefined) as never);
        await vi.waitFor(() => expect(h.client.find).toHaveBeenCalledOnce());

        h.client.find.mockRejectedValueOnce(new Error('no answer'));
        h.hapAccessory.emit('identify' as never, true as never, (() => undefined) as never);
        await vi.waitFor(() => expect(h.log.warn).toHaveBeenCalled());
    });

    it('does nothing while the robot is disconnected', async () => {
        const h = createHarness();

        h.hapAccessory.emit('identify' as never, true as never, (() => undefined) as never);
        await Promise.resolve();
        expect(h.client.find).not.toHaveBeenCalled();
    });
});

describe('shutdown', () => {
    it('ends the robot connection even when it never connected', () => {
        const h = createHarness();

        h.shutdown();
        expect(h.client.end).toHaveBeenCalledOnce();
    });
});

describe('error logging', () => {
    it('logs an error once with the iRobot app text, and the recovery', () => {
        const h = createHarness();

        h.connect();
        h.emitState(robotState({ error: 2 }));
        h.emitState(robotState({ error: 2 }));
        expect(h.log.warn).toHaveBeenCalledTimes(1);
        expect(h.log.warn.mock.calls[0].join(' ')).toContain('Main brushes stuck');

        h.log.info.mockClear();
        h.emitState(robotState({ error: 0 }));
        expect(h.log.info.mock.calls.flat().join(' ')).toContain('no longer reports an error');
    });

    it('puts the robot name in front of every message', () => {
        const h = createHarness();

        h.connect();
        expect(h.log.info.mock.calls[0][0]).toMatch(/^\[Roomba\] /);
    });
});

describe('map versions (issue #39)', () => {
    it('refreshes a stale user_pmapv_id from the robot state', () => {
        const h = createHarness({}, { multiRoom: true });

        h.hapAccessory.context.maps = [{ pmap_id: 'A', user_pmapv_id: 'v1', regions: [] }];
        h.connect();
        h.emitState(robotState({ pmaps: [{ A: 'v2' }, { UNKNOWN: 'v9' }] }));

        expect(h.hapAccessory.context.maps).toEqual([{ pmap_id: 'A', user_pmapv_id: 'v2', regions: [] }]);
    });
});

describe('learning rooms from a mission', () => {
    it('saves the map and creates a switch per room, and keeps the selection on the next update', async () => {
        const h = createHarness({}, { multiRoom: true });
        const mission = (version: string) => robotState({ lastCommand: { pmap_id: 'A', user_pmapv_id: version, regions: [regions[1], regions[2]] } });

        h.connect();
        h.emitState(mission('v1'));

        const switches = () => h.hapAccessory.services.filter(s => s.UUID === Service.Switch.UUID).map(s => s.subtype);

        expect(switches()).toEqual(['0:2:rid', '0:3:rid']);

        await h.write(Service.Switch, Characteristic.On, true, '0:3:rid');
        expect(h.hapAccessory.context.activeRooms).toEqual(['3:rid']);

        // The same map again with a new version: the selection stays.
        h.emitState(robotState({ lastCommand: { pmap_id: 'B', user_pmapv_id: 'w1', regions: [] } }));
        expect(h.hapAccessory.context.activeRooms).toEqual(['3:rid']);
        expect(await h.read(Service.Switch, Characteristic.On, '0:3:rid')).toBe(true);
    });

    it('does not create room switches for a robot without room support', () => {
        const h = createHarness();

        h.connect();
        h.emitState(robotState({ lastCommand: { pmap_id: 'A', user_pmapv_id: 'v1', regions } }));

        expect(h.hapAccessory.context.maps).toBeUndefined();
    });
});

describe('cached services', () => {
    it('keeps the same service when the robot is renamed in the iRobot app, instead of adding a duplicate', () => {
        const first = createHarness({}, { name: 'Old name' });
        const battery = first.service(Service.Battery, 'Battery-Service');

        resetCreated();
        const second = createHarness({}, { name: 'New name' }, first.hapAccessory as never);

        expect(second.service(Service.Battery, 'Battery-Service')).toBe(battery);
        expect(battery.displayName).toBe('New name Battery');
        expect(first.hapAccessory.services.filter(s => s.UUID === Service.Battery.UUID)).toHaveLength(1);
    });

    it('replaces the main service when accessoryType changes, also after a rename', () => {
        const fan = createHarness({}, { name: 'Old name' });

        expect(fan.service(Service.Fanv2, 'Main-Service')).toBeDefined();

        resetCreated();
        const asSwitch = createHarness({ accessoryType: 'switch' }, { name: 'New name' }, fan.hapAccessory as never);

        expect(asSwitch.service(Service.Switch, 'Main-Service')).toBeDefined();
        expect(fan.hapAccessory.services.filter(s => s.subtype === 'Main-Service')).toHaveLength(1);
        expect(fan.hapAccessory.services.some(s => s.UUID === Service.Fanv2.UUID)).toBe(false);
    });

    it('removes a cached cleaning power slider once fanSpeed is turned off', () => {
        const first = createHarness();

        first.service(Service.Fanv2, 'Main-Service').getCharacteristic(Characteristic.RotationSpeed);

        resetCreated();
        const second = createHarness({ fanSpeed: false }, {}, first.hapAccessory as never);

        expect(second.service(Service.Fanv2, 'Main-Service').testCharacteristic(Characteristic.RotationSpeed)).toBe(false);
    });

    it('removes cached bin sensors and the stuck sensor once the settings turn them off', () => {
        const first = createHarness({ bin: 'filter:contact:motion' });

        expect(first.service(Service.ContactSensor, 'Contact-Bin')).toBeDefined();
        expect(first.service(Service.MotionSensor, 'Stuck-MotionSensor')).toBeDefined();

        resetCreated();
        createHarness({ bin: 'contact', hideStuckSensor: true }, {}, first.hapAccessory as never);

        const subtypes = first.hapAccessory.services.map(service => service.subtype);

        expect(subtypes).toContain('Contact-Bin');
        expect(subtypes).not.toContain('Filter-Bin');
        expect(subtypes).not.toContain('Motion-Bin');
        expect(subtypes).not.toContain('Stuck-MotionSensor');
    });

    it('removes cached room switches when the robot is no longer treated as one with rooms', () => {
        const first = createHarness({}, { multiRoom: true });

        first.hapAccessory.context.maps = [{ pmap_id: 'm', user_pmapv_id: 'v', regions }];
        first.hapAccessory.context.activeRooms = ['2:rid'];
        first.accessory['roomSwitches'].update();
        expect(first.hapAccessory.services.filter(service => service.UUID === Service.Switch.UUID && service.subtype !== 'Main-Service').length).toBeGreaterThan(0);

        resetCreated();
        createHarness({}, { multiRoom: false }, first.hapAccessory as never);

        expect(first.hapAccessory.services.filter(service => service.UUID === Service.Switch.UUID)).toHaveLength(0);
        expect(first.hapAccessory.context.activeRooms).toEqual([]);
    });

    it('removes the cached room mode when the robot no longer has rooms', () => {
        const first = createHarness({}, { multiRoom: true });

        expect(first.service(Service.Fanv2, 'Main-Service').testCharacteristic(Characteristic.TargetFanState)).toBe(true);

        resetCreated();
        const second = createHarness({}, { multiRoom: false }, first.hapAccessory as never);

        expect(second.service(Service.Fanv2, 'Main-Service').testCharacteristic(Characteristic.TargetFanState)).toBe(false);
    });

    it('keeps the slider when fanSpeed is on or missing', () => {
        const first = createHarness();

        first.service(Service.Fanv2, 'Main-Service').getCharacteristic(Characteristic.RotationSpeed);

        resetCreated();
        const second = createHarness({}, {}, first.hapAccessory as never);

        expect(second.service(Service.Fanv2, 'Main-Service').testCharacteristic(Characteristic.RotationSpeed)).toBe(true);
    });
});

describe('cleaning power slider', () => {
    it('is added when the robot reports carpet boost, and sends the matching command', async () => {
        const h = createHarness();

        h.connect();
        h.emitState(robotState({ cap: { carpetBoost: 1 }, carpetBoost: true, vacHigh: false }));
        expect(await h.read(Service.Fanv2, Characteristic.RotationSpeed)).toBe(66);

        await h.write(Service.Fanv2, Characteristic.RotationSpeed, 100);
        expect(h.client.setCarpetBoostPerformance).toHaveBeenCalledOnce();
    });

    it('is not added for a switch', () => {
        const h = createHarness({ accessoryType: 'switch' });

        h.connect();
        h.emitState(robotState({ cap: { carpetBoost: 1 }, carpetBoost: true, vacHigh: false }));
        expect(h.service(Service.Switch, 'Main-Service').testCharacteristic(Characteristic.RotationSpeed)).toBe(false);
    });
});

it('created exactly one client per accessory', () => {
    resetCreated();
    createHarness();
    expect(created.clients).toHaveLength(1);
});
