/**
 * Types for the data the robot reports and the plugin keeps.
 *
 * Names follow what the robot sends, so a field here can be looked up in the dorita980 documentation.
 */

/** One room or zone on a map. `region_id` and `type` together identify it (`type` is `rid` for a room, `zid` for a zone). */
export interface MapRegion {
    region_id?: string;
    type?: string;
    /** Cleaning settings of the region, as the iRobot app sent them. Kept as they are. */
    parameters?: object;
}

/** What the robot reports in `lastCommand`: the last mission that was started. */
export interface LastCommand {
    /** Id of the map the mission used. `null` or missing when the mission was not for a map. */
    pmap_id?: string | null;
    /** Version of that map. A mission with an old version is refused with error 32. */
    user_pmapv_id?: string;
    regions?: MapRegion[];
}

/** One map the plugin saved: a floor plan with its rooms. */
export interface SavedMap {
    pmap_id: string;
    user_pmapv_id: string;
    regions: MapRegion[];
}

/** The part of the robot state (the `state` event of dorita980) that this plugin reads. */
export interface RobotState {
    cleanMissionStatus: {
        /** What the robot is doing in general: `clean`, `quick`, `spot`, `none`, ... */
        cycle: string;
        /** The step of the cycle: `run`, `charge`, `stuck`, ... */
        phase: string;
        /** Error code, 0 when there is none. See `errors.ts`. */
        error?: number;
        [key: string]: string | number | boolean | undefined;
    };
    /** Battery level in percent. */
    batPct: number;
    /** Bin state. Some models (for example the M6) have no bin sensor and leave it out. */
    bin?: { full?: boolean, present?: boolean };
    lastCommand: LastCommand;
    /** Maps the robot has, as `[{ "<pmap_id>": "<user_pmapv_id>" }]`. */
    pmaps?: Record<string, string>[];
    /** Capabilities of the robot. `maps: 1` means it keeps maps, `carpetBoost: 1` means it has carpet boost. */
    cap?: { maps?: number, carpetBoost?: number };
    carpetBoost?: boolean;
    vacHigh?: boolean;
    padWetness?: { disposable?: number, reusable?: number };
}

/** The mission status inside a `RobotState`. */
export type CleanMissionStatus = RobotState['cleanMissionStatus'];
