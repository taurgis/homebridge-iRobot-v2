/**
 * TLS cipher suites for the robot connection.
 *
 * A robot accepts one of two cipher suites, depending on its firmware. The plugin tries them in order.
 */

import type { Robot } from '../discovery/robot';

export const ROBOT_CIPHERS = ['AES128-SHA256', 'TLS_AES_256_GCM_SHA384'];

/**
 * The cipher a robot starts with. `j` series robots only accept the second one, so they skip the first.
 *
 * The choice is per robot. `@karlvr/dorita980` also reads the process-wide `ROBOT_CIPHERS` environment variable and lets
 * it win over the option we pass, so the plugin never sets that variable: it would force the cipher on every robot.
 *
 * @param robot - The robot; its sku (or model) tells the series
 *
 * @returns Index into `ROBOT_CIPHERS`
 */
export function initialCipherIndex(robot: Pick<Robot, 'model'> & { info?: { sku?: string } }): number {
    const series = robot.info?.sku ?? robot.model ?? '';

    return series.startsWith('j') ? ROBOT_CIPHERS.indexOf('TLS_AES_256_GCM_SHA384') : 0;
}

/**
 * Check if a connection error means that another cipher might work.
 *
 * @param error - The error from the connection
 *
 * @returns `true` for a TLS error or a rejected identifier (which robots answer when the cipher is wrong)
 */
export function shouldTryDifferentCipher(error: Error): boolean {
    return error.message.includes('TLS') || error.message.toLowerCase().includes('identifier rejected');
}
