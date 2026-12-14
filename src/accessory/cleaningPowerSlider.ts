import type { Characteristic as HapCharacteristic, CharacteristicValue, Service } from 'homebridge';
import { CARPET_MODE_NAMES, getPowerKind, getPowerSpeed, PowerKind, speedToCarpetMode, speedToWetness } from '../cleaningPower';
import type { ResolvedConfig } from '../config';
import type { RobotState } from '../types/robotState';
import type { RobotConnection } from './robotConnection';
import type { RobotLog } from './robotLog';

/**
 * The cleaning power (carpet boost or pad wetness) as the fan's speed slider. See `specs/cleaning-power.md`.
 *
 * The robot tells us in its state which setting it has, so the slider is added on the first state that shows one.
 * A switch has no slider, and `fanSpeed: false` turns the slider off.
 */
export class CleaningPowerSlider {
    private kind: PowerKind | undefined;
    private speed = 66;

    /**
     * @param service - The main service of the robot
     * @param Characteristic - The HAP characteristic classes
     * @param connection - The robot connection, for sending the command
     * @param log - The log of this robot
     * @param enabled - False for a switch (`accessoryType`) or when `fanSpeed` is off
     */
    constructor(
        private readonly service: Service,
        private readonly Characteristic: typeof HapCharacteristic,
        private readonly connection: RobotConnection,
        private readonly log: RobotLog,
        private readonly enabled: boolean,
        private readonly requireConnection: () => void,
    ) {}

    /** Convenience for the accessory: is the slider wanted with these settings? */
    static isWanted(settings: Pick<ResolvedConfig, 'accessoryType' | 'fanSpeed'>): boolean {
        return settings.accessoryType === 'fan' && settings.fanSpeed;
    }

    /** Show the power the robot reports. */
    update(state: RobotState): void {
        const kind = getPowerKind(state);
        const speed = getPowerSpeed(state);

        if (!this.enabled || !kind || speed === undefined) {
            return;
        }

        this.speed = speed;

        if (!this.kind) {
            this.kind = kind;
            this.service.getCharacteristic(this.Characteristic.RotationSpeed)
                .setProps({ minValue: 0, maxValue: 100, minStep: 1 })
                .onGet(() => {
                    this.requireConnection();

                    return this.speed;
                })
                .onSet(value => this.handleSet(value));
            this.log.info(kind === 'wetness' ? 'has pad wetness control' : 'has carpet boost control', '(fan speed in the Home app)');
        }
        this.service.updateCharacteristic(this.Characteristic.RotationSpeed, speed);
    }

    /** Handle a change of the slider in HomeKit. A value of 0 is HomeKit turning the fan off, which is ignored. */
    private async handleSet(value: CharacteristicValue): Promise<void> {
        const speed = value as number;

        if (speed === 0) {
            return;
        }
        // Tell HomeKit when the robot cannot be reached, so the Home app shows "No Response" and the slider jumps back.
        this.requireConnection();

        try {
            const robot = this.connection.commands;

            if (this.kind === 'wetness') {
                const wetness = speedToWetness(speed);

                this.log.info('setting pad wetness to', wetness.disposable);
                await robot.setPreferences({ padWetness: wetness });
            } else {
                const mode = speedToCarpetMode(speed);

                this.log.info('setting cleaning power to', CARPET_MODE_NAMES[mode]);
                if (mode === 'eco') {
                    await robot.setCarpetBoostEco();
                } else if (mode === 'auto') {
                    await robot.setCarpetBoostAuto();
                } else {
                    await robot.setCarpetBoostPerformance();
                }
            }
            this.speed = speed <= 33 ? 33 : speed <= 66 ? 66 : 100;
        } catch (err) {
            this.log.error('could not change the cleaning power:', String(err));
            throw err;
        }
    }
}
