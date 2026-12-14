// Simulated iRobot state machine. Pure logic, no networking, so it is easy to unit test.

import { describeError } from './errors.mjs';
import { modelFor } from './models.mjs';

const PHASES = {
    charge: { phase: 'charge' },
    run: { phase: 'run' },
    pause: { phase: 'stop' },
    dock: { phase: 'hmUsrDock' },
    stuck: { phase: 'stuck' },
    evac: { phase: 'evac' },
    done: { phase: 'hmPostMsn' },
};

/** Error code the firmware reports when a mission references a map version that no longer exists (issue #39). */
export const ERROR_SMART_MAP = 32;

export class MockRobot {
    /**
     * @param {object} options
     * @param {string} [options.model] one of the keys of `MODELS` (default `i7`)
     * @param {number} [options.missionMinutes] robot minutes a mission takes before it finishes; 0 never finishes
     */
    constructor({ blid = 'MOCKBLID0001', name = 'Mock Roomba', model = 'i7', sku, batPct = 100, binFull = false, missionMinutes = 0 } = {}) {
        const profile = modelFor(model);

        this.blid = blid;
        this.model = model;
        this.profile = profile;
        this.sku = sku ?? profile.sku;
        this.missionMinutes = missionMinutes;
        // 600 and 900 series report `quick` for a normal mission; i, j, s and Braava report `clean`.
        this.cleanCycle = profile.rooms ? 'clean' : 'quick';
        this.state = {
            name,
            sku: this.sku,
            batPct,
            cap: { ...profile.cap },
            cleanMissionStatus: {
                cycle: 'none', phase: 'charge', expireM: 0, rechrgM: 0, error: 0, notReady: 0, mssnM: 0, sqft: 0, initiator: 'localApp', nMssn: 0,
            },
            lastCommand: { command: 'none', initiator: 'localApp', time: 0 },
            signal: { rssi: -50, snr: 40 },
            softwareVer: 'mock-1.0',
            ...profile.preferences,
        };
        if (profile.bin) {
            this.state.bin = { present: true, full: binFull };
        }
        if (profile.mop) {
            // Braava: no bin, but a pad, a tank and a lid. Behaviour and spray amount live in rankOverlap / padWetness.
            Object.assign(this.state, {
                detectedPad: 'reusableDry',
                mopReady: { lidClosed: true, tankPresent: true },
                tankLvl: 100,
                rankOverlap: 67,
                padWetness: { disposable: 2, reusable: 2 },
            });
        }
        if (profile.rooms) {
            // The robot lists its maps as `[{ <pmap_id>: <user_pmapv_id> }]`.
            this.state.pmaps = [{ MOCKPMAP0001: 'v1' }];
            this.regions = [
                { region_id: '1', type: 'rid', region_name: 'Kitchen' },
                { region_id: '2', type: 'rid', region_name: 'Living room' },
                { region_id: '3', type: 'rid', region_name: 'Bedroom' },
            ];
        }
    }

    /** Version of the map the robot currently considers the latest. */
    get mapVersion() {
        return this.state.pmaps && Object.values(this.state.pmaps[0])[0];
    }

    /** Apply a command received on the `cmd` topic. Returns true when the command was understood. */
    command(cmd) {
        const status = this.state.cleanMissionStatus;

        this.state.lastCommand = { command: cmd.command, initiator: cmd.initiator ?? 'localApp', time: cmd.time ?? 0 };
        if (cmd.pmap_id) {
            Object.assign(this.state.lastCommand, {
                pmap_id: cmd.pmap_id,
                regions: cmd.regions,
                user_pmapv_id: cmd.user_pmapv_id,
            });
            if (cmd.ordered !== undefined) {
                this.state.lastCommand.ordered = cmd.ordered;
            }
        }

        switch (cmd.command) {
            case 'start':
            case 'clean':
            case 'resume':
                if (status.phase === 'stuck') {
                    return true;
                }
                if (cmd.pmap_id && cmd.user_pmapv_id !== undefined && this.state.pmaps && cmd.user_pmapv_id !== this.mapVersion) {
                    // The plugin cached an older map than the robot has: the firmware refuses the mission.
                    this.setError(ERROR_SMART_MAP, { phase: 'pause' });
                    return true;
                }
                status.error = 0;
                status.notReady = 0;
                if (cmd.command !== 'resume' || status.phase === 'charge') {
                    status.nMssn += 1;
                    status.mssnM = 0;
                    status.sqft = 0;
                    // Starting a whole-home clean on a mapped robot creates a new map version, as seen in issue #39.
                    if (this.state.pmaps && !cmd.pmap_id) {
                        this.bumpMap();
                    }
                }
                status.cycle = this.cleanCycle;
                this.#setPhase('run');
                return true;
            case 'pause':
            case 'stop':
                if (status.phase === 'run') {
                    this.#setPhase('pause');
                }
                return true;
            case 'dock':
                if (status.phase !== 'charge') {
                    this.#setPhase('dock');
                }
                return true;
            case 'find':
                return true;
            default:
                return false;
        }
    }

    /** Apply a `delta` shadow update (preferences). Unknown preferences are ignored, as on the real robot. */
    delta(state) {
        for (const [key, value] of Object.entries(state)) {
            if (key in this.profile.preferences || key === 'rankOverlap' || key === 'padWetness') {
                if (key in this.state) {
                    this.state[key] = typeof this.profile.preferences[key] === 'boolean' ? !!value : value;
                }
            }
        }
        return true;
    }

    /** Make the robot report that it is stuck, as the real firmware does when it gets trapped. */
    getStuck(code = 1) {
        this.setError(code, { phase: 'stuck' });
    }

    /**
     * Report an error code. `phase` is the phase the robot ends up in: `stuck` for physical problems,
     * `pause` (reported as `stop`) when it refuses to run.
     */
    setError(code, { phase = 'stuck' } = {}) {
        const status = this.state.cleanMissionStatus;

        status.error = code;
        status.notReady = phase === 'stuck' ? 0 : 7;
        this.#setPhase(phase);
        this.lastErrorText = describeError(code);
    }

    clearError() {
        const status = this.state.cleanMissionStatus;

        status.error = 0;
        status.notReady = 0;
        this.lastErrorText = undefined;
        if (status.phase === 'stuck') {
            this.#setPhase('pause');
        }
    }

    /** Publish a new map version, which invalidates `user_pmapv_id` values that clients cached. */
    bumpMap() {
        const [pmapId] = Object.keys(this.state.pmaps[0]);

        this.state.pmaps[0][pmapId] = `v${Number(this.mapVersion.slice(1)) + 1}`;
    }

    setBinFull(full) {
        if (this.state.bin) {
            this.state.bin.full = full;
        }
    }

    /** Advance the simulation by `minutes` of robot time. */
    tick(minutes = 1) {
        const status = this.state.cleanMissionStatus;

        if (status.phase === 'run') {
            status.mssnM += minutes;
            status.sqft += minutes * 8;
            this.state.batPct = Math.max(0, this.state.batPct - minutes);
            if (this.state.mopReady) {
                this.state.tankLvl = Math.max(0, this.state.tankLvl - minutes);
            }
            if (this.missionMinutes > 0 && status.mssnM >= this.missionMinutes) {
                this.#setPhase('done');
            } else if (this.state.batPct <= 15) {
                this.#setPhase('dock');
            }
        } else if (status.phase === 'hmUsrDock' || status.phase === 'hmPostMsn') {
            // A finished mission empties the bin first when the model has a Clean Base.
            const finished = status.phase === 'hmPostMsn';

            if (finished && this.state.bin) {
                this.state.bin.full = false;
            }
            this.#setPhase(finished && this.profile.evac ? 'evac' : 'charge');
        } else if (status.phase === 'evac') {
            this.#setPhase('charge');
        } else if (status.phase === 'charge') {
            this.state.batPct = Math.min(100, this.state.batPct + 2 * minutes);
        }
        if (status.phase === 'charge') {
            status.cycle = 'none';
        }
    }

    #setPhase(name) {
        Object.assign(this.state.cleanMissionStatus, PHASES[name]);
    }

    /** The message shape the robot publishes on `$aws/things/<blid>/shadow/update`. */
    shadowUpdate() {
        return { state: { reported: structuredClone(this.state) } };
    }
}
