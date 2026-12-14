import { API, DynamicPlatformPlugin, Logger, PlatformAccessory, PlatformConfig, Service, Characteristic } from 'homebridge';

import { resolveConfig, ResolvedConfig } from './config';
import type { RoombaContext } from './types/roombaContext';

import { PLATFORM_NAME, PLUGIN_NAME } from './settings';
import { iRobotPlatformAccessory } from './platformAccessory';
import { getRoombas, Robot, toCachedRobot } from './getRoombas';

/**
 * HomebridgePlatform
 *
 * This class is the main constructor for the iRobot Homebridge plugin.
 */
export class iRobotPlatform implements DynamicPlatformPlugin {
    public readonly Service: typeof Service;
    public readonly Characteristic: typeof Characteristic;

    /** The settings with every default applied (see `config.ts`). */
    public readonly config: ResolvedConfig;

    /** Accessories that Homebridge restored from its cache, waiting to be matched with a discovered robot. */
    public readonly accessories: PlatformAccessory<RoombaContext>[] = [];

    constructor(
        public readonly log: Logger,
        rawConfig: PlatformConfig,
        public readonly api: API,
    ) {
        this.Service = api.hap.Service;
        this.Characteristic = api.hap.Characteristic;
        this.config = resolveConfig(rawConfig);

        this.log.debug('Finished initializing platform:', this.config.name);

        this.api.on('didFinishLaunching', () => {
            this.log.debug('Executed didFinishLaunching callback');

            this.discoverDevices().catch((err) => this.log.error('Robot discovery failed:', String(err)));
        });
    }

    /**
   * This function is invoked when homebridge restores cached accessories from disk at startup.
   * It should be used to setup event handlers for characteristics and update respective values.
   */
    configureAccessory(accessory: PlatformAccessory<RoombaContext>) {
        this.log.info('Loading accessory from cache:', accessory.displayName);

        // add the restored accessory to the accessories cache so we can track if it has already been registered
        this.accessories.push(accessory);
    }

    /**
   * Register discovered devices as accessories.
   */
    async discoverDevices() {
        if (!this.config.manualDiscovery && (!this.config.email || !this.config.password)) {
            this.log.warn('No email or password provided. Exiting setup');

            return;
        }

        const roombas = await getRoombas(this.config, this.log);

        // loop over the discovered devices and register each one if it has not already been registered
        for (const device of roombas) {
            if (this.config.disableMultiRoom) {
                device.multiRoom = false;
            }

            try {
                this.addRobot(device);
            } catch (err) {
                // One broken robot must not keep the others from starting.
                this.log.error('Could not set up roomba', device.name, ':', String(err));
            }
        }
    }

    /** Create the accessory of one robot, or restore the cached one. */
    private addRobot(device: Robot) {
        // Use the device's blid as part of the UUID to make sure a unique ID is created
        const uuid = this.api.hap.uuid.generate(device.blid);

        /*
         * See if an accessory with the same uuid has already been registered and restored from
         * the cached devices we stored in the `configureAccessory` method above
        */
        const existingAccessory = this.accessories.find(accessory => accessory.UUID === uuid);

        if (existingAccessory) {
            // the Roomba already exists
            this.log.info('Restoring existing accessory from cache:', existingAccessory.displayName);

            // The custom UI reads the address and model from here, and the address can change between runs.
            existingAccessory.context.device = toCachedRobot(device);

            new iRobotPlatformAccessory(this, existingAccessory, device);

            this.api.updatePlatformAccessories([existingAccessory]);
        } else {
            // the Roomba does not yet exist, so we need to create it
            this.log.info('Adding new accessory:', device.name);

            // create a new accessory
            const accessory = new this.api.platformAccessory<RoombaContext>(device.name, uuid);

            accessory.context.device = toCachedRobot(device);

            new iRobotPlatformAccessory(this, accessory, device);

            this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
        }
    }
}
