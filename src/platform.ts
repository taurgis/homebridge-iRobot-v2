import { API, DynamicPlatformPlugin, Logger, PlatformAccessory, PlatformConfig, Service, Characteristic } from 'homebridge';

import { RoombaAccessory } from './accessory/roombaAccessory';
import { resolveConfig, ResolvedConfig } from './config';
import { discoverRobots } from './discovery/discoverRobots';
import { Robot, toCachedRobot } from './discovery/robot';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings';
import type { RoombaContext } from './types/roombaContext';

/**
 * The Homebridge platform of this plugin.
 *
 * Homebridge creates one instance. It restores the accessories it saved in its cache, finds the robots (see
 * `discoverRobots`) and creates one `RoombaAccessory` per robot.
 */
export class RoombaPlatform implements DynamicPlatformPlugin {
    public readonly Service: typeof Service;
    public readonly Characteristic: typeof Characteristic;

    /** The settings with every default applied (see `config.ts`). */
    public readonly config: ResolvedConfig;

    /** Accessories that Homebridge restored from its cache, by UUID, waiting to be matched with a discovered robot. */
    public readonly accessories = new Map<string, PlatformAccessory<RoombaContext>>();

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

    /** Homebridge calls this once for every accessory it restores from its cache at startup. */
    configureAccessory(accessory: PlatformAccessory) {
        this.log.info('Loading accessory from cache:', accessory.displayName);

        // Homebridge 2 types the cached context as unknown. It was written by this plugin, and every field of
        // `RoombaContext` is refreshed or optional when the accessory is restored, so the cast is safe.
        this.accessories.set(accessory.UUID, accessory as PlatformAccessory<RoombaContext>);
    }

    /** Find the robots and create or restore the accessory of each one. */
    async discoverDevices() {
        if (!this.config.manualDiscovery && (!this.config.email || !this.config.password)) {
            this.log.warn('No email or password provided. Exiting setup');

            return;
        }

        if (this.config.manualDiscovery) {
            this.removeUnconfiguredAccessories();
        }

        const robots = await discoverRobots(this.config, this.log);

        for (const robot of robots) {
            if (this.config.disableMultiRoom) {
                robot.multiRoom = false;
            }

            try {
                this.addRobot(robot);
            } catch (err) {
                // One broken robot must not keep the others from starting.
                this.log.error('Could not set up roomba', robot.name, ':', String(err));
            }
        }
    }

    /**
     * Remove the cached accessories of robots that are no longer in the config.
     *
     * Only with manual configuration: then the config is the full list of robots. A robot that is configured but offline
     * keeps its accessory. With a cloud login the list comes from the iRobot servers, and a failed login must never
     * wipe the HomeKit setup, so those accessories are kept.
     */
    private removeUnconfiguredAccessories() {
        const configured = new Set(this.config.roombas.flatMap(robot => robot.blid ? [this.api.hap.uuid.generate(robot.blid)] : []));
        const stale = [...this.accessories.values()].filter(accessory => !configured.has(accessory.UUID));

        for (const accessory of stale) {
            this.log.info('Removing accessory of a robot that is no longer in the config:', accessory.displayName);
            this.accessories.delete(accessory.UUID);
        }
        if (stale.length > 0) {
            this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, stale);
        }
    }

    /** Create the accessory of one robot, or restore the cached one. */
    private addRobot(robot: Robot) {
        // The UUID comes from the robot's blid (its unique id), so a robot keeps its HomeKit identity across restarts.
        const uuid = this.api.hap.uuid.generate(robot.blid);
        const cached = this.accessories.get(uuid);

        if (cached) {
            this.log.info('Restoring existing accessory from cache:', cached.displayName);

            // The custom UI reads the address and model from here, and the address can change between runs.
            cached.context.robot = toCachedRobot(robot);
            // Versions before this one saved the robot as `context.device`.
            delete cached.context.device;

            new RoombaAccessory(this, cached, robot);

            this.api.updatePlatformAccessories([cached]);
        } else {
            this.log.info('Adding new accessory:', robot.name);

            const accessory = new this.api.platformAccessory<RoombaContext>(robot.name, uuid);

            accessory.context.robot = toCachedRobot(robot);

            new RoombaAccessory(this, accessory, robot);

            this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
        }
    }
}
