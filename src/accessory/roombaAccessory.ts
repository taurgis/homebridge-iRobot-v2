import type { CharacteristicValue, PlatformAccessory, Service, WithUUID } from 'homebridge';
import type { BinSensor } from '../config';
import { describeError, ERROR_SMART_MAP } from '../errors';
import type { Robot } from '../discovery/robot';
import type { RoombaPlatform } from '../platform';
import { mergeMapUpdate, refreshMapVersions } from '../rooms';
import type { CleanMissionStatus, LastCommand, RobotState } from '../types/robotState';
import type { RoombaContext } from '../types/roombaContext';
import { getBinSensors } from './binSensors';
import { CleaningController } from './cleaningController';
import { CleaningPowerSlider } from './cleaningPowerSlider';
import { createHapValues, HapValues } from './hapValues';
import { HomeKitState, toHomeKitState } from './homekitState';
import { createRobotLog, RobotLog } from './robotLog';
import { RobotConnection } from './robotConnection';
import { RoomSwitches } from './roomSwitches';
import { findOrAddService } from './serviceHelpers';

/**
 * One Roomba in HomeKit.
 *
 * This class builds the HomeKit services, connects them to the robot and translates between the two. The pieces that
 * can stand alone are in their own files in this folder: `RobotConnection` (MQTT), `CleaningController` (start and stop),
 * `RoomSwitches`, `CleaningPowerSlider`, `toHomeKitState` (robot state to values), `hapValues` (values to HomeKit numbers)
 * and `activeStatus` (the `status` setting).
 */
export class RoombaAccessory {
    private readonly log: RobotLog;
    private readonly connection: RobotConnection;
    private readonly roomSwitches: RoomSwitches;
    private readonly cleaning: CleaningController;
    private readonly powerSlider: CleaningPowerSlider;
    private readonly hap: HapValues;
    private readonly binSensorTypes: BinSensor[];

    private readonly mainService: Service;
    private readonly batteryService: Service;
    private stuckSensor: Service | undefined;
    private binFilterService: Service | undefined;
    private binContactService: Service | undefined;
    private binMotionService: Service | undefined;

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
        this.cleaning = new CleaningController(this.connection, this.log, accessory, platform.config.offAction, robot.multiRoom);
        this.roomSwitches = new RoomSwitches(platform, accessory, this.log, roomByRoom => this.setRoomMode(roomByRoom));
        this.hap = createHapValues(platform.Characteristic);

        this.platform.api.on('shutdown', () => {
            this.log.info('disconnecting');
            this.connection.disconnect();
        });

        this.setAccessoryInformation();

        this.mainService = this.getMainService();
        this.mainService.setPrimaryService(true);
        this.removeCachedSlider();
        this.removeCachedRoomMode();
        this.powerSlider = new CleaningPowerSlider(
            this.mainService, platform.Characteristic, this.connection, this.log, CleaningPowerSlider.isWanted(platform.config), () => this.requireConnection(),
        );

        if (!this.robot.multiRoom) {
            // The switches of an earlier run stay in Homebridge's cache when the user turns rooms off.
            this.roomSwitches.removeAll();
        } else if (this.accessory.context.maps !== undefined) {
            this.roomSwitches.update();
        }

        this.removeUnwantedCachedSensors();
        this.addBinServices();
        this.batteryService = this.addService(this.platform.Service.Battery, `${robot.name} Battery`, 'Battery-Service');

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

    /**
     * Remove the room mode characteristic (`TargetFanState`) that an earlier run cached, for a robot that no longer has
     * rooms (`disableMultiRoom`) or that is now a switch. Same reason as the slider: Homebridge keeps it on disk.
     */
    private removeCachedRoomMode(): void {
        const roomMode = this.platform.Characteristic.TargetFanState;

        if ((!this.robot.multiRoom || this.isSwitch) && this.mainService.testCharacteristic(roomMode)) {
            this.mainService.removeCharacteristic(this.mainService.getCharacteristic(roomMode));
        }
    }

    /**
     * Remove sensors that an earlier run cached and the settings no longer ask for (`bin`, `ignoreMultiRoomBin`,
     * `hideStuckSensor`). Homebridge keeps services on disk between runs, so without this a sensor the user switched off
     * would stay in the Home app.
     */
    private removeUnwantedCachedSensors(): void {
        const wanted = new Set<string>();

        if (this.binSensorTypes.includes('filter')) {
            wanted.add('Filter-Bin');
        }
        if (this.binSensorTypes.includes('contact')) {
            wanted.add('Contact-Bin');
        }
        if (this.binSensorTypes.includes('motion')) {
            wanted.add('Motion-Bin');
        }
        if (!this.platform.config.hideStuckSensor) {
            wanted.add('Stuck-MotionSensor');
        }

        for (const service of [...this.accessory.services]) {
            if (service.subtype && ['Filter-Bin', 'Contact-Bin', 'Motion-Bin', 'Stuck-MotionSensor'].includes(service.subtype) && !wanted.has(service.subtype)) {
                this.accessory.removeService(service);
            }
        }
    }

    private addBinServices(): void {
        const { Service } = this.platform;
        const name = this.robot.name;

        if (this.binSensorTypes.includes('filter')) {
            this.binFilterService = this.addService(Service.FilterMaintenance, `${name} Bin Filter`, 'Filter-Bin');
        }
        if (this.binSensorTypes.includes('contact')) {
            this.binContactService = this.addService(Service.ContactSensor, `${name} Bin Contact`, 'Contact-Bin');
        }
        if (this.binSensorTypes.includes('motion')) {
            this.binMotionService = this.addService(Service.MotionSensor, `${name} Bin Motion`, 'Motion-Bin');
        }
    }

    /** Connect every characteristic that HomeKit reads or writes to the robot. */
    private addHandlers(): void {
        const { Characteristic } = this.platform;
        const state = () => this.homeKitState;

        this.mainService.getCharacteristic(this.onCharacteristic)
            .onSet(value => {
                this.requireConnection();

                return this.cleaning.setActive(value === this.platform.Characteristic.Active.ACTIVE || value === true);
            })
            .onGet(() => this.readWhenConnected(() => this.isSwitch ? state().isCleaning : this.hap.active(state().isCleaning)));

        if (!this.isSwitch) {
            this.mainService.getCharacteristic(Characteristic.CurrentFanState)
                .onGet(() => this.readWhenConnected(() => this.hap.currentFanState(state().fanState)));
        }

        // A switch has no room mode characteristic: turning a room on selects room-by-room cleaning by itself.
        if (this.robot.multiRoom && !this.isSwitch) {
            this.mainService.getCharacteristic(Characteristic.TargetFanState)
                .onGet(() => this.readWhenConnected(() => this.hap.targetFanState(this.cleaning.isRoomMode)))
                .onSet(value => this.handleCleanModeSet(value));
        }

        this.binFilterService?.getCharacteristic(Characteristic.FilterChangeIndication)
            .onGet(() => this.readWhenConnected(() => this.hap.filterIndication(state().isBinFull)));
        // Without a life level the Homebridge UI and some Home apps show an empty "%". The bin is either usable or full.
        this.binFilterService?.getCharacteristic(Characteristic.FilterLifeLevel)
            .onGet(() => this.readWhenConnected(() => this.hap.filterLifeLevel(state().isBinFull)));
        this.binContactService?.getCharacteristic(Characteristic.ContactSensorState)
            .onGet(() => this.readWhenConnected(() => this.hap.contactState(state().isBinFull)));
        this.binMotionService?.getCharacteristic(Characteristic.MotionDetected)
            .onGet(() => this.readWhenConnected(() => state().isBinFull));

        this.batteryService.getCharacteristic(Characteristic.StatusLowBattery)
            .onGet(() => this.readWhenConnected(() => this.hap.lowBatteryStatus(state().battery.isLow)));
        this.batteryService.getCharacteristic(Characteristic.BatteryLevel)
            .onGet(() => this.readWhenConnected(() => state().battery.level));
        this.batteryService.getCharacteristic(Characteristic.ChargingState)
            .onGet(() => this.readWhenConnected(() => this.hap.chargingState(state().battery.isCharging)));

        this.stuckSensor?.getCharacteristic(Characteristic.MotionDetected)
            .onGet(() => this.readWhenConnected(() => state().isStuck));
    }

    /**
     * Answer a read from HomeKit with the last known value, or with a "no response" error while the robot is not connected.
     *
     * Reads are cheap on purpose: HomeKit asks very often, so no network call happens here.
     */
    private readWhenConnected<T extends CharacteristicValue>(value: () => T): T {
        this.requireConnection();

        return value();
    }

    /**
     * Throw HomeKit's "no response" error while the robot is not connected.
     *
     * Without this, a write would be accepted and then dropped: the tile in the Home app would turn on and stay on
     * although the robot never got the command.
     */
    private requireConnection(): void {
        if (!this.connection.isConnected) {
            throw new this.platform.api.hap.HapStatusError(this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Robot state in, HomeKit values out
    // ---------------------------------------------------------------------------------------------------------------

    /** Called for every state the robot reports. */
    private onRobotState(state: RobotState): void {
        this.logRobotError(state.cleanMissionStatus.error);
        this.refreshSavedMapVersions(state.pmaps);
        this.powerSlider.update(state);
        this.logMissionChange(state);

        const lastCommand = state.lastCommand;

        if (this.robot.multiRoom && lastCommand.pmap_id !== null && lastCommand.pmap_id !== undefined && lastCommand.pmap_id !== this.lastCommand.pmap_id) {
            this.updateMap(lastCommand);
        }

        this.lastMissionStatus = state.cleanMissionStatus;
        this.lastCommand = lastCommand;
        this.homeKitState = toHomeKitState(state, this.platform.config, this.homeKitState.isBinFull, this.homeKitState.battery.level);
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
            this.mainService.updateCharacteristic(Characteristic.Active, this.hap.active(state.isCleaning));
            this.mainService.updateCharacteristic(Characteristic.CurrentFanState, this.hap.currentFanState(state.fanState));
        }

        this.binFilterService?.updateCharacteristic(Characteristic.FilterChangeIndication, this.hap.filterIndication(state.isBinFull));
        this.binFilterService?.updateCharacteristic(Characteristic.FilterLifeLevel, this.hap.filterLifeLevel(state.isBinFull));
        this.binContactService?.updateCharacteristic(Characteristic.ContactSensorState, this.hap.contactState(state.isBinFull));
        this.binMotionService?.updateCharacteristic(Characteristic.MotionDetected, state.isBinFull);
        this.stuckSensor?.updateCharacteristic(Characteristic.MotionDetected, state.isStuck);

        this.batteryService.updateCharacteristic(Characteristic.BatteryLevel, state.battery.level);
        this.batteryService.updateCharacteristic(Characteristic.StatusLowBattery, this.hap.lowBatteryStatus(state.battery.isLow));
        this.batteryService.updateCharacteristic(Characteristic.ChargingState, this.hap.chargingState(state.battery.isCharging));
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
    // Commands from HomeKit
    // ---------------------------------------------------------------------------------------------------------------

    /** Switch between cleaning everywhere and cleaning the selected rooms. */
    private setRoomMode(roomByRoom: boolean): void {
        if (this.isSwitch) {
            this.cleaning.isRoomMode = roomByRoom;
        } else {
            this.mainService.setCharacteristic(this.platform.Characteristic.TargetFanState, this.hap.targetFanState(roomByRoom));
        }
    }

    /** HomeKit changed the clean mode (the `TargetFanState` of the fan): `MANUAL` is room by room. */
    private handleCleanModeSet(value: CharacteristicValue): void {
        if (this.connection.isConnected) {
            this.cleaning.isRoomMode = value === this.platform.Characteristic.TargetFanState.MANUAL;
            this.log.info('mode set to', this.cleaning.isRoomMode ? 'room by room' : 'everywhere');
        }
    }

    /** Make the robot beep, so the user can find it. */
    private async identify(): Promise<void> {
        if (this.connection.isConnected) {
            await this.connection.commands.find();

            this.log.info('identifying (some models do not beep when they are docked)');
        }
    }
}
