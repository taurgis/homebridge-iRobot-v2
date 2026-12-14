import { EventEmitter } from 'node:events';
import { vi } from 'vitest';

/** Every fake client the plugin created, in order, and the arguments it was created with. */
export const created = { clients: [] as FakeLocal[], args: [] as unknown[][] };

/** A stand-in for `dorita980.Local`: an event emitter whose commands are spies that succeed. */
export class FakeLocal extends EventEmitter {
    end = vi.fn();
    clean = vi.fn().mockResolvedValue({});
    resume = vi.fn().mockResolvedValue({});
    cleanRoom = vi.fn().mockResolvedValue({});
    pause = vi.fn().mockResolvedValue({});
    stop = vi.fn().mockResolvedValue({});
    dock = vi.fn().mockResolvedValue({});
    find = vi.fn().mockResolvedValue({});
    setPreferences = vi.fn().mockResolvedValue({});
    setCarpetBoostEco = vi.fn().mockResolvedValue({});
    setCarpetBoostAuto = vi.fn().mockResolvedValue({});
    setCarpetBoostPerformance = vi.fn().mockResolvedValue({});

    constructor(...args: unknown[]) {
        super();
        created.clients.push(this);
        created.args.push(args);
    }
}

/** Use as `vi.mock('@karlvr/dorita980', async () => (await import('./helpers/mockDorita')).moduleMock)`. */
export const moduleMock = { default: { Local: FakeLocal } };

export function resetCreated(): void {
    created.clients.length = 0;
    created.args.length = 0;
}
