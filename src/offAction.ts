/**
 * What the robot does when HomeKit turns it off.
 *
 * The setting is `<first>:<second>`. The first command stops the cleaning (`pause` or `stop`), and the second one,
 * sent a few seconds later, sends the robot somewhere (`dock` or `find`) or nothing (`none`).
 */

export type FirstAction = 'pause' | 'stop';
export type SecondAction = 'dock' | 'find';

export interface OffAction {
    first: FirstAction;
    /** `undefined` when the setting ends in `none`: there is no second command. */
    second: SecondAction | undefined;
}

export const DEFAULT_OFF_ACTION = 'pause:dock';

/**
 * Read the `offAction` setting. An unknown or missing value falls back to the default `pause:dock`, so a typo in a
 * hand-written config never leads to a call of a command the robot does not have.
 *
 * @param setting - The `offAction` value from the config
 */
export function parseOffAction(setting: unknown): OffAction {
    const [first, second] = (typeof setting === 'string' ? setting : DEFAULT_OFF_ACTION).split(':');

    if ((first !== 'pause' && first !== 'stop') || (second !== 'dock' && second !== 'find' && second !== 'none')) {
        return parseOffAction(DEFAULT_OFF_ACTION);
    }

    return { first, second: second === 'none' ? undefined : second };
}
