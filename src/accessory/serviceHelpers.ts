import type { Characteristic, PlatformAccessory, Service, WithUUID } from 'homebridge';

/** What the helpers need from the platform. */
interface HapClasses {
    Service: typeof Service;
    Characteristic: typeof Characteristic;
}

/**
 * Find a service of an accessory by its subtype, or add it.
 *
 * The subtype is the stable identity of a service. The display name is not: it contains the robot's name, which the
 * user can change in the iRobot app, and HomeKit refuses a second service with the same type and subtype. A service
 * found under its old name is renamed.
 *
 * @param hap - The HomeKit classes (`platform`)
 * @param accessory - The accessory that holds the service
 * @param type - The HomeKit service type
 * @param name - The display name the service should have
 * @param subtype - The stable id of the service on this accessory
 */
export function findOrAddService(hap: HapClasses, accessory: PlatformAccessory, type: WithUUID<typeof Service>, name: string, subtype: string): Service {
    const existing = accessory.getServiceById(type, subtype) ??
        // Services cached by an older version of the plugin may have another subtype but the right name.
        accessory.services.find(service => service.UUID === type.UUID && service.displayName === name);

    if (!existing) {
        return accessory.addService(type, name, subtype);
    }
    if (existing.displayName !== name) {
        existing.displayName = name;
        existing.setCharacteristic(hap.Characteristic.Name, name);
    }

    return existing;
}
