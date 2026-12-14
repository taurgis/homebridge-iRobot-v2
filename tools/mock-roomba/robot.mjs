// Simulated iRobot state machine. Pure logic, no networking, so it is easy to unit test.

const PHASES = {
    charge: { cycle: 'none', phase: 'charge' },
    run: { cycle: 'quick', phase: 'run' },
    pause: { cycle: 'quick', phase: 'stop' },
    dock: { cycle: 'quick', phase: 'hmUsrDock' },
    stuck: { cycle: 'quick', phase: 'stuck' },
};

export class MockRobot {
    constructor({ blid = 'MOCKBLID0001', name = 'Mock Roomba', sku = 'i715020', batPct = 100, binFull = false } = {}) {
        this.blid = blid;
        this.sku = sku;
        this.state = {
            name,
            sku,
            batPct,
            bin: { present: true, full: binFull },
            cap: { pose: 1, ota: 2, multiPass: 2, carpetBoost: 1, pp: 1, binFullDetect: 1, langOta: 1, maps: 1, edge: 1, eco: 1, svcConf: 1 },
            cleanMissionStatus: {
                cycle: 'none', phase: 'charge', expireM: 0, rechrgM: 0, error: 0, notReady: 0, mssnM: 0, sqft: 0, initiator: 'localApp', nMssn: 0,
            },
            lastCommand: { command: 'none', initiator: 'localApp', time: 0 },
            signal: { rssi: -50, snr: 40 },
            vacHigh: false,
        };
    }

    /** Apply a command received on the `cmd` topic. Returns true when the command was understood. */
    command(cmd) {
        const status = this.state.cleanMissionStatus;

        this.state.lastCommand = { command: cmd.command, initiator: cmd.initiator ?? 'localApp', time: cmd.time ?? 0 };
        if (cmd.pmap_id) {
            this.state.lastCommand.pmap_id = cmd.pmap_id;
            this.state.lastCommand.regions = cmd.regions;
        }

        switch (cmd.command) {
            case 'start':
            case 'clean':
            case 'resume':
                if (status.phase === 'stuck') {
                    return true;
                }
                if (cmd.command !== 'resume' || status.phase === 'charge') {
                    status.nMssn += 1;
                    status.mssnM = 0;
                }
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

    /** Apply a `delta` shadow update (preferences). */
    delta(state) {
        if ('vacHigh' in state) {
            this.state.vacHigh = !!state.vacHigh;
        }
        return true;
    }

    /** Make the robot report that it is stuck, as the real firmware does when it gets trapped. */
    getStuck() {
        this.#setPhase('stuck');
    }

    setBinFull(full) {
        this.state.bin.full = full;
    }

    /** Advance the simulation by `minutes` of robot time. */
    tick(minutes = 1) {
        const status = this.state.cleanMissionStatus;

        if (status.phase === 'run') {
            status.mssnM += minutes;
            this.state.batPct = Math.max(0, this.state.batPct - minutes);
            if (this.state.batPct <= 15) {
                this.#setPhase('dock');
            }
        } else if (status.phase === 'hmUsrDock') {
            this.#setPhase('charge');
        } else if (status.phase === 'charge') {
            this.state.batPct = Math.min(100, this.state.batPct + 2 * minutes);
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
