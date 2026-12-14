import type { Characteristic as HapCharacteristic } from 'homebridge';
import type { FanState } from './homekitState';

/**
 * Turn the plain values of `HomeKitState` into the numbers HomeKit uses.
 *
 * HomeKit uses numbers such as `0` and `1` for many choices. The names come from HAP-NodeJS (for example
 * `CurrentFanState.BLOWING_AIR`), so the code says what the number means.
 *
 * @param Characteristic - The HAP characteristic classes (`platform.Characteristic`)
 */
export function createHapValues(Characteristic: typeof HapCharacteristic) {
    return {
        active: (isCleaning: boolean): number => isCleaning ? Characteristic.Active.ACTIVE : Characteristic.Active.INACTIVE,

        currentFanState: (fanState: FanState): number => ({
            inactive: Characteristic.CurrentFanState.INACTIVE,
            idle: Characteristic.CurrentFanState.IDLE,
            blowing: Characteristic.CurrentFanState.BLOWING_AIR,
        })[fanState],

        /** `MANUAL` means "room by room", `AUTO` means "clean everywhere". */
        targetFanState: (isRoomMode: boolean): number => isRoomMode ? Characteristic.TargetFanState.MANUAL : Characteristic.TargetFanState.AUTO,

        filterIndication: (isBinFull: boolean): number =>
            isBinFull ? Characteristic.FilterChangeIndication.CHANGE_FILTER : Characteristic.FilterChangeIndication.FILTER_OK,

        /** 100 % while the bin has room, 0 % when it is full. */
        filterLifeLevel: (isBinFull: boolean): number => isBinFull ? 0 : 100,

        contactState: (isBinFull: boolean): number =>
            isBinFull ? Characteristic.ContactSensorState.CONTACT_NOT_DETECTED : Characteristic.ContactSensorState.CONTACT_DETECTED,

        lowBatteryStatus: (isLow: boolean): number =>
            isLow ? Characteristic.StatusLowBattery.BATTERY_LEVEL_LOW : Characteristic.StatusLowBattery.BATTERY_LEVEL_NORMAL,

        chargingState: (isCharging: boolean): number =>
            isCharging ? Characteristic.ChargingState.CHARGING : Characteristic.ChargingState.NOT_CHARGING,
    };
}

/** The HomeKit values of one robot, made by `createHapValues`. */
export type HapValues = ReturnType<typeof createHapValues>;
