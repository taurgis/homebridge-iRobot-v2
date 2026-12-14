import type { CharacteristicValue, PlatformAccessory, Service, WithUUID } from 'homebridge';
import type { BinSensor } from '../config';
import { describeError, ERROR_SMART_MAP } from '../errors';
import type { Robot } from '../getRoombas';
import type { RoombaPlatform } from '../platform';
import { CARPET_MODE_NAMES, getPowerKind, getPowerSpeed, PowerKind, speedToCarpetMode, speedToWetness } from '../cleaningPower';
import { mergeMapUpdate, refreshMapVersions, roomKey } from '../rooms';
import type { CleanMissionStatus, LastCommand, RobotState } from '../types/robotState';
import type { RoombaContext } from '../types/roombaContext';
import { getBinSensors } from './binSensors';
import { FanState, HomeKitState, toHomeKitState } from './homekitState';
import { createRobotLog, RobotLog } from './robotLog';
import { RobotConnection } from './robotConnection';
import { RoomSwitches } from './roomSwitches';
import { findOrAddService } from './serviceHelpers';

/** After HomeKit turns a robot with rooms on, wait this long so that scenes can still change the room selection. */
export const SCENE_SETTLE_DELAY_MS = 1000;

/** The second command of an off action (for example `dock`) is sent this long after the first one (`pause`). */
export const SECOND_OFF_ACTION_DELAY_MS = 5000;

/**
 * One Roomba in HomeKit.
 *
 * This class builds the HomeKit services, connects them to the robot and translates between the two. The pieces that
 * can stand alone are in their own files in this folder: `RobotConnection` (MQTT), `RoomSwitches`, `toHomeKitState`
 * (robot state to HomeKit values) and `activeStatus` (the `status` setting).
 */
export class RoombaAccessory {
    private readonly log: RobotLog;
    private readonly connection: RobotConnection;
    private readonly roomSwitches: RoomSwitches;
    private readonly binSensorTypes: BinSensor[];

    private readonly mainService: Service;
    private readonly batteryService: Service;
    private stuckSensor: Service | undefined;
    private binFilterService: Service | undefined;
    private binContactService: Service | undefined;
    private binMotionService: Service | undefined;

    private isStarting = false;
    private isRoomMode = false;
    private powerKind: PowerKind | undefined;
    private powerSpeed = 66;
    private lastMissionStatus: CleanMissionStatus = { cycle: '', phase: '' };
    private lastCommand: LastCommand = { pmap_id: null };
    private lastError = 0;
    private homeKitState: HomeKitState = {
        isCleaning: false,
        fanState: 'idle',
        isBinFull: false,
        isStuck: false,
        battery: { level: 50, isLow: false, isCharging: true },
    };

    constructor(
        private readonly platform: RoombaPlatform,
        private readonly accessory: PlatformAccessory<RoombaContext>,
        private readonly robot: Robot,
    ) {
        this.log = createRobotLog(platform.log, robot.name);
        this.binSensorTypes = getBinSensors(robot.multiRoom, platform.config);
        this.connection = new RobotConnection(robot, this.log, state => this.onRobotState(state));
        this.roomSwitches = new RoomSwitches(platform, accessory, this.log, roomByRoom => this.setRoomMode(roomByRoom));

        this.platform.api.on('shutdown', () => {
            this.log.info('disconnecting');
            this.connection.disconnect();
        });

        this.setAccessoryInformation();

        this.mainService = this.getMainService();
        this.mainService.setPrimaryService(true);
        this.removeCachedSlider();

        if (this.robot.multiRoom && this.accessory.context.maps !== undefined) {
            this.roomSwitches.update();
        }

        this.addBinServices();
        this.batteryService = this.addService(this.platform.Service.Battery, `${robot.name}'s Battery`, 'Battery-Service');

        if (!this.platform.config.hideStuckSensor) {
            this.stuckSensor = this.addService(this.platform.Service.MotionSensor, `${robot.name} Stuck`, 'Stuck-MotionSensor');
        }

        this.addHandlers();
        this.connection.connect();

        this.log.info('accessory configured');
    }

    private get isSwitch(): boolean {
        return this.platform.config.accessoryType === 'switch';
    }

    /** The characteristic that turns the robot on and off: `On` for a switch, `Active` for a fan. */
    private get onCharacteristic() {
        return this.isSwitch ? this.platform.Characteristic.On : this.platform.Characteristic.Active;
    }

    private addService(type: WithUUID<typeof Service>, name: string, subtype: string): Service {
        return findOrAddService(this.platform, this.accessory, type, name, subtype);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Building the HomeKit services
    // ---------------------------------------------------------------------------------------------------------------

    private setAccessoryInformation(): void {
        const { Characteristic } = this.platform;

        this.accessory.getService(this.platform.Service.AccessoryInformation)!
            .setCharacteristic(Characteristic.Manufacturer, 'iRobot')
            .setCharacteristic(Characteristic.Model, this.robot.model || this.robot.info.sku || 'N/A')
            .setCharacteristic(Characteristic.SerialNumber, this.robot.info.serialNum || this.accessory.UUID || 'N/A')
            .setCharacteristic(Characteristic.FirmwareRevision, this.robot.info.sw || this.robot.info.ver || 'N/A');

        // HomeKit asks the accessory to identify itself with this event. The old `on('set')` callback API needs a
        // callback that is never called here, so HomeKit would wait for it and Homebridge would warn about a slow write.
        this.accessory.on('identify', () => {
            this.identify().catch((err) => this.log.warn('could not identify:', String(err)));
        });
    }

    /**
     * Find or create the main HomeKit service for the robot.
     *
     * If the cached accessory has the other kind of service (the user changed `accessoryType`), it is removed first,
     * because both would otherwise show up in the Home app under the same name.
     */
    private getMainService(): Service {
        const wanted = this.isSwitch ? this.platform.Service.Switch : this.platform.Service.Fanv2;
        const cached = this.accessory.services.find(service => service.subtype === 'Main-Service') ??
            this.accessory.getService(this.robot.name);

        if (cached && cached.UUID !== wanted.UUID) {
            this.accessory.removeService(cached);
        }

        return this.addService(wanted, this.robot.name, 'Main-Service');
    }

    /**
     * Remove a cleaning power slider that an earlier run cached, when the user has turned the slider off since.
     *
     * Homebridge keeps characteristics on disk between runs, so without this the slider would stay in the Home app.
     */
    private removeCachedSlider(): void {
        const slider = this.platform.Characteristic.RotationSpeed;

        if (!this.platform.config.fanSpeed && this.mainService.testCharacteristic(slider)) {
            this.mainService.removeCharacteristic(this.mainService.getCharacteristic(slider));
        }
    }

    private addBinServices(): void {
        const { Service } = this.platform;
        const name = this.robot.name;

        if (this.binSensorTypes.includes('filter')) {
            this.binFilterService = this.addService(Service.FilterMaintenance, `${name}'s Bin Filter`, 'Filter-Bin');
        }
        if (this.binSensorTypes.includes('contact')) {
            this.binContactService = this.addService(Service.ContactSensor, `${name}'s Bin Contact Sensor`, 'Contact-Bin');
        }
        if (this.binSensorTypes.includes('motion')) {
            this.binMotionService = this.addService(Service.MotionSensor, `${name}'s Bin Motion Sensor`, 'Motion-Bin');
        }
    }

    /** Connect every characteristic that HomeKit reads or writes to the robot. */
    private addHandlers(): void {
        const { Characteristic } = this.platform;
        const state = () => this.homeKitState;

        this.mainService.getCharacteristic(this.onCharacteristic)
            .onSet(value => this.handleActiveSet(value))
            .onGet(() => this.readWhenConnected(() => this.isSwitch ? state().isCleaning : this.toActive(state().isCleaning)));

        if (!this.isSwitch) {
            this.mainService.getCharacteristic(Characteristic.CurrentFanState)
                .onGet(() => this.readWhenConnected(() => this.toCurrentFanState(state().fanState)));
        }

        // A switch has no room mode characteristic: turning a room on selects room-by-room cleaning by itself.
        if (this.robot.multiRoom && !this.isSwitch) {
            this.mainService.getCharacteristic(Characteristic.TargetFanState)
                .onGet(() => this.readWhenConnected(() => this.toTargetFanState(this.isRoomMode)))
                .onSet(value => this.handleCleanModeSet(value));
        }

        this.binFilterService?.getCharacteristic(Characteristic.FilterChangeIndication)
            .onGet(() => this.readWhenConnected(() => this.toFilterIndication(state().isBinFull)));
        this.binContactService?.getCharacteristic(Characteristic.ContactSensorState)
            .onGet(() => this.readWhenConnected(() => this.toContactState(state().isBinFull)));
        this.binMotionService?.getCharacteristic(Characteristic.MotionDetected)
            .onGet(() => this.readWhenConnected(() => state().isBinFull));

        this.batteryService.getCharacteristic(Characteristic.StatusLowBattery)
            .onGet(() => this.readWhenConnected(() => this.toLowBatteryStatus(state().battery.isLow)));
        this.batteryService.getCharacteristic(Characteristic.BatteryLevel)
            .onGet(() => this.readWhenConnected(() => state().battery.level));
        this.batteryService.getCharacteristic(Characteristic.ChargingState)
            .onGet(() => this.readWhenConnected(() => this.toChargingState(state().battery.isCharging)));

        this.stuckSensor?.getCharacteristic(Characteristic.MotionDetected)
            .onGet(() => this.readWhenConnected(() => state().isStuck));
    }

    /**
     * Answer a read from HomeKit with the last known value, or with a "no response" error while the robot is not connected.
     *
     * Reads are cheap on purpose: HomeKit asks very often, so no network call happens here.
     */
    private readWhenConnected<T extends CharacteristicValue>(value: () => T): T {
        if (!this.connection.isConnected) {
            throw new this.platform.api.hap.HapStatusError(this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
        }

        return value();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Translating plain values to HomeKit constants
    // ---------------------------------------------------------------------------------------------------------------

    private toActive(isCleaning: boolean): number {
        const { Active } = this.platform.Characteristic;

        return isCleaning ? Active.ACTIVE : Active.INACTIVE;
    }

    private toCurrentFanState(fanState: FanState): number {
        const { CurrentFanState } = this.platform.Characteristic;

        return { inactive: CurrentFanState.INACTIVE, idle: CurrentFanState.IDLE, blowing: CurrentFanState.BLOWING_AIR }[fanState];
    }

    private toTargetFanState(isRoomMode: boolean): number {
        const { TargetFanState } = this.platform.Characteristic;

        return isRoomMode ? TargetFanState.MANUAL : TargetFanState.AUTO;
    }

    private toFilterIndication(isBinFull: boolean): number {
        const { FilterChangeIndication } = this.platform.Characteristic;

        return isBinFull ? FilterChangeIndication.CHANGE_FILTER : FilterChangeIndication.FILTER_OK;
    }

    private toContactState(isBinFull: boolean): number {
        const { ContactSensorState } = this.platform.Characteristic;

        return isBinFull ? ContactSensorState.CONTACT_NOT_DETECTED : ContactSensorState.CONTACT_DETECTED;
    }

    private toLowBatteryStatus(isLow: boolean): number {
        const { StatusLowBattery } = this.platform.Characteristic;

        return isLow ? StatusLowBattery.BATTERY_LEVEL_LOW : StatusLowBattery.BATTERY_LEVEL_NORMAL;
    }

    private toChargingState(isCharging: boolean): number {
        const { ChargingState } = this.platform.Characteristic;

        return isCharging ? ChargingState.CHARGING : ChargingState.NOT_CHARGING;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Robot state in, HomeKit values out
    // ---------------------------------------------------------------------------------------------------------------

    /** Called for every state the robot reports. */
    private onRobotState(state: RobotState): void {
        this.logRobotError(state.cleanMissionStatus.error);
        this.refreshSavedMapVersions(state.pmaps);
        this.updatePower(state);
        this.logMissionChange(state);

        const lastCommand = state.lastCommand;

        if (this.robot.multiRoom && lastCommand.pmap_id !== null && lastCommand.pmap_id !== undefined && lastCommand.pmap_id !== this.lastCommand.pmap_id) {
            this.updateMap(lastCommand);
        }

        this.lastMissionStatus = state.cleanMissionStatus;
        this.lastCommand = lastCommand;
        this.homeKitState = toHomeKitState(state, this.platform.config, this.homeKitState.isBinFull);
        this.pushToHomeKit();
    }

    private logMissionChange(state: RobotState): void {
        const mission = state.cleanMissionStatus;

        if (mission.cycle === this.lastMissionStatus.cycle && mission.phase === this.lastMissionStatus.phase) {
            return;
        }

        this.log.debug('mission update:',
            '\n cleanMissionStatus:', JSON.stringify(mission, null, 2),
            '\n batPct:', state.batPct,
            '\n bin:', JSON.stringify(state.bin),
            '\n lastCommand:', JSON.stringify(state.lastCommand));

        if (mission.phase === 'stuck' && this.lastMissionStatus.phase !== 'stuck') {
            this.log.warn('is stuck!');
        } else if (this.lastMissionStatus.phase === 'stuck' && mission.phase !== 'stuck') {
            this.log.info('is free again');
        }
    }

    /** Send the values that HomeKit shows to HomeKit, so that apps update without asking. */
    private pushToHomeKit(): void {
        const { Characteristic } = this.platform;
        const state = this.homeKitState;

        if (this.isSwitch) {
            this.mainService.updateCharacteristic(Characteristic.On, state.isCleaning);
        } else {
            this.mainService.updateCharacteristic(Characteristic.Active, this.toActive(state.isCleaning));
            this.mainService.updateCharacteristic(Characteristic.CurrentFanState, this.toCurrentFanState(state.fanState));
        }

        this.binFilterService?.updateCharacteristic(Characteristic.FilterChangeIndication, this.toFilterIndication(state.isBinFull));
        this.binContactService?.updateCharacteristic(Characteristic.ContactSensorState, this.toContactState(state.isBinFull));
        this.binMotionService?.updateCharacteristic(Characteristic.MotionDetected, state.isBinFull);
        this.stuckSensor?.updateCharacteristic(Characteristic.MotionDetected, state.isStuck);

        this.batteryService.updateCharacteristic(Characteristic.BatteryLevel, state.battery.level);
        this.batteryService.updateCharacteristic(Characteristic.StatusLowBattery, this.toLowBatteryStatus(state.battery.isLow));
        this.batteryService.updateCharacteristic(Characteristic.ChargingState, this.toChargingState(state.battery.isCharging));
    }

    /**
     * Log a robot error once when it appears, with the text the iRobot app shows for it.
     *
     * Error 32 means the robot refused a mission because the map version we sent is out of date. The plugin fixes that
     * by itself (see `refreshMapVersions`), so the message says to try again instead of blaming the user.
     */
    private logRobotError(code: number | undefined): void {
        const error = code ?? 0;

        if (error === this.lastError) {
            return;
        }
        this.lastError = error;

        if (error === 0) {
            this.log.info('no longer reports an error');
        } else if (error === ERROR_SMART_MAP) {
            this.log.warn(`reports error ${error} (${describeError(error)}): the saved map version was out of date. It has been refreshed from the robot, try starting again.`);
        } else {
            this.log.warn(`reports error ${error}: ${describeError(error)}`);
        }
    }

    private refreshSavedMapVersions(pmaps: Record<string, string>[] | undefined): void {
        for (const change of refreshMapVersions(this.accessory.context.maps, pmaps)) {
            this.log.info(`updating the version of map ${change.pmapId} from ${change.from} to ${change.to}`);
        }
    }

    /** Save what the last mission tells us about the maps and rooms, then rebuild the room switches. */
    private updateMap(lastCommand: LastCommand): void {
        this.log.info('updating the saved map and rooms (map', lastCommand.pmap_id, ')');

        this.accessory.context.maps = mergeMapUpdate(this.accessory.context.maps, lastCommand);

        this.log.debug('saved maps:', JSON.stringify(this.accessory.context.maps));
        this.roomSwitches.update();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Cleaning power slider
    // ---------------------------------------------------------------------------------------------------------------

    /**
     * Show the cleaning power (carpet boost or pad wetness) as the fan's speed slider.
     *
     * The robot tells us in its state which setting it has, so the slider is added on the first update that shows one.
     * A switch has no slider, and `fanSpeed: false` turns the slider off.
     */
    private updatePower(state: RobotState): void {
        const kind = getPowerKind(state);
        const speed = getPowerSpeed(state);

        if (!kind || speed === undefined || this.isSwitch || !this.platform.config.fanSpeed) {
            return;
        }

        this.powerSpeed = speed;

        if (!this.powerKind) {
            this.powerKind = kind;
            this.mainService.getCharacteristic(this.platform.Characteristic.RotationSpeed)
                .setProps({ minValue: 0, maxValue: 100, minStep: 1 })
                .onGet(() => this.powerSpeed)
                .onSet(value => this.handlePowerSet(value));
            this.log.info(kind === 'wetness' ? 'has pad wetness control' : 'has carpet boost control', '(fan speed in the Home app)');
        }
        this.mainService.updateCharacteristic(this.platform.Characteristic.RotationSpeed, speed);
    }

    /** Handle a change of the fan speed slider in HomeKit. A value of 0 is HomeKit turning the fan off, which is ignored. */
    private async handlePowerSet(value: CharacteristicValue): Promise<void> {
        const speed = value as number;

        if (!this.connection.isConnected || speed === 0) {
            return;
        }

        try {
            const robot = this.connection.commands;

            if (this.powerKind === 'wetness') {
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
            this.powerSpeed = speed <= 33 ? 33 : speed <= 66 ? 66 : 100;
        } catch (err) {
            this.log.error('could not change the cleaning power:', String(err));
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Commands from HomeKit
    // ---------------------------------------------------------------------------------------------------------------

    /** Switch between cleaning everywhere and cleaning the selected rooms. */
    private setRoomMode(roomByRoom: boolean): void {
        if (this.isSwitch) {
            this.isRoomMode = roomByRoom;
        } else {
            this.mainService.setCharacteristic(this.platform.Characteristic.TargetFanState, this.toTargetFanState(roomByRoom));
        }
    }

    /** HomeKit changed the clean mode (the `TargetFanState` of the fan): `MANUAL` is room by room. */
    private handleCleanModeSet(value: CharacteristicValue): void {
        if (this.connection.isConnected) {
            this.isRoomMode = value === this.platform.Characteristic.TargetFanState.MANUAL;
            this.log.info('mode set to', this.isRoomMode ? 'room by room' : 'everywhere');
        }
    }

    /** Make the robot beep, so the user can find it. */
    private async identify(): Promise<void> {
        if (this.connection.isConnected) {
            await this.connection.commands.find();

            this.log.info('identifying (some models do not beep when they are docked)');
        }
    }

    /** HomeKit turned the robot on or off. */
    private async handleActiveSet(value: CharacteristicValue): Promise<void> {
        if (!this.connection.isConnected) {
            return;
        }

        const { first, second } = this.platform.config.offAction;
        const turnOn = value === this.platform.Characteristic.Active.ACTIVE || value === true;

        try {
            if (turnOn) {
                if (this.isStarting) {
                    this.log.info('is already starting a cycle, skipping');

                    return;
                }
                this.isStarting = true;

                // Give scenes a chance to change the room selection first.
                setTimeout(() => void this.startCleaningSafely(), this.robot.multiRoom ? SCENE_SETTLE_DELAY_MS : 0);
            } else {
                await this.connection.commands[first]();
                this.log.info('stopping the clean cycle');

                if (second) {
                    setTimeout(() => void this.runSecondOffAction(second), SECOND_OFF_ACTION_DELAY_MS);
                }
                this.isStarting = false;
            }
        } catch (err) {
            this.log.warn('could not set the robot to', turnOn ? 'clean' : first);
            this.log.error(String(err));
            this.isStarting = false;
        }
    }

    /** Start cleaning after the delay. Errors are logged here, because nobody awaits this call. */
    private async startCleaningSafely(): Promise<void> {
        try {
            await this.startCleaning();
        } catch (err) {
            this.log.warn('could not start cleaning');
            this.log.error(String(err));
        } finally {
            // Always allow the next start, also when the robot refused this one.
            this.isStarting = false;
        }
    }

    /** Send the second command of the off action (for example `dock`). Errors are logged here, because nobody awaits this call. */
    private async runSecondOffAction(second: 'dock' | 'find'): Promise<void> {
        this.log.info('executing second action:', second);

        try {
            await this.connection.commands[second]();
        } catch (err) {
            this.log.error(`could not ${second}:`, String(err));
        }
    }

    /**
     * Send the start command: whole home, or the selected rooms when in room-by-room mode.
     *
     * Room-by-room mode with no room selected does nothing but log a warning, because there is nothing to clean.
     */
    private async startCleaning(): Promise<void> {
        const robot = this.connection.commands;

        this.log.info('starting a clean cycle. Room by room:', this.isRoomMode);

        if (!this.isRoomMode) {
            await robot.clean();
            await robot.resume();

            return;
        }

        const { maps, activeMap, activeRooms = [] } = this.accessory.context;
        const map = activeMap === undefined ? undefined : maps?.[activeMap];

        if (!map || activeRooms.length === 0) {
            this.log.warn('room-by-room mode is on but no room is switched on, nothing to clean');

            return;
        }

        const mission = {
            ordered: 1,
            pmap_id: map.pmap_id,
            user_pmapv_id: map.user_pmapv_id,
            // `ordered: 1` makes the robot clean in this order, so keep the order in which the user switched the rooms on.
            regions: activeRooms.flatMap(key => map.regions.filter(region => roomKey(region.region_id, region.type) === key)),
        };

        this.log.debug('clean room mission:\n', JSON.stringify(mission));
        await robot.cleanRoom(mission);
    }
}
