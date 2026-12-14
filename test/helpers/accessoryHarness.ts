import { Accessory, Characteristic, HAPStatus, HapStatusError, Service, uuid } from '@homebridge/hap-nodejs';
import { vi } from 'vitest';
import { RoombaAccessory } from '../../src/accessory/roombaAccessory';
import { resolveConfig } from '../../src/config';
import type { Robot } from '../../src/discovery/robot';
import type { RobotState } from '../../src/types/robotState';
import { created } from './mockDorita';

export function fakeLog() {
    return { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
}

export const defaultRobot = {
    name: 'Roomba',
    blid: 'MOCKBLID0001',
    password: 'mock-password',
    ip: '127.0.0.1',
    model: 'i7',
    multiRoom: false,
    info: { sku: 'i715020', sw: '1.0' },
} as Robot;

/** A robot state as the robot reports it, with only the fields a test cares about. */
export function robotState(overrides: Partial<RobotState> & { phase?: string, cycle?: string, error?: number } = {}): RobotState {
    const { phase = 'charge', cycle = 'none', error = 0, ...rest } = overrides;

    return { cleanMissionStatus: { cycle, phase, error }, batPct: 80, lastCommand: {}, ...rest };
}

/**
 * Build a real `RoombaAccessory` on a real HAP accessory, with the robot client replaced by `FakeLocal`.
 * The tests then drive it the way HomeKit and the robot do: by reading characteristics and emitting robot events.
 */
export function createHarness(config: object = {}, robotOverrides: Partial<Robot> = {}, existing?: Accessory & { context: Record<string, unknown> }) {
    const log = fakeLog();
    const robot = { ...defaultRobot, ...robotOverrides } as Robot;
    const hapAccessory = existing ?? Object.assign(new Accessory(robot.name, uuid.generate(robot.blid)), { context: {} as Record<string, unknown> });
    const apiEvents: Record<string, () => void> = {};
    const platform = {
        config: resolveConfig({ name: 'iRobot', ...config }),
        log,
        Service,
        Characteristic,
        api: { on: vi.fn((event: string, callback: () => void) => { apiEvents[event] = callback; }), hap: { HapStatusError, HAPStatus } },
    };
    const accessory = new RoombaAccessory(platform as never, hapAccessory as never, robot);
    const client = created.clients[created.clients.length - 1];

    return {
        accessory,
        hapAccessory,
        platform,
        log,
        client,
        robot,
        shutdown: () => apiEvents['shutdown'](),
        connect: () => client.emit('connect'),
        emitState: (state: RobotState) => client.emit('state', state),
        service: (type: typeof Service, subtype?: string) => subtype ? hapAccessory.getServiceById(type, subtype)! : hapAccessory.getService(type)!,
        /** Read a characteristic the way HomeKit does. */
        read: (type: typeof Service, characteristic: typeof Characteristic.Active, subtype?: string) =>
            (subtype ? hapAccessory.getServiceById(type, subtype)! : hapAccessory.getService(type)!).getCharacteristic(characteristic).handleGetRequest(),
        /** Write a characteristic the way HomeKit does. */
        write: (type: typeof Service, characteristic: typeof Characteristic.Active, value: number | boolean, subtype?: string) =>
            (subtype ? hapAccessory.getServiceById(type, subtype)! : hapAccessory.getService(type)!).getCharacteristic(characteristic).handleSetRequest(value),
    };
}
