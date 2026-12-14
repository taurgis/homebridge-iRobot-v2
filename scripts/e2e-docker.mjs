// End-to-end check against the running Docker stack (`npm run docker:up`).
// Homebridge talks to the mock Roomba through the real plugin. This script drives it through the Homebridge UI API, the
// same way the Home app would drive it through HomeKit, and breaks things through the mock's control API
// (`tools/mock-roomba/README.md`): errors, a dropped connection, a robot that goes away, broken messages.

import { expectStays, logSince, mock, phase, service, setValue, sleep, value, waitFor } from './lib/e2e.mjs';

const ROBOT = 'Mock Roomba';
const STUCK = 'Mock Roomba Stuck';
const BATTERY = 'Mock Roomba\'s Battery';
const FAN = { active: 'Active', state: 'CurrentFanState' };

const isActive = async () => value(ROBOT, FAN.active);

// A stack that was used before may leave the robot in any state: put it back on the dock with a full battery.
await mock(1, '/clear-error');
await mock(1, '/battery', { pct: 100 });
await mock(1, '/command', { command: 'dock' });

await waitFor('the Roomba shows up as a HomeKit accessory', () => service(ROBOT));
await waitFor('the plugin is connected and follows the robot', async () => {
    await mock(1, '/battery', { pct: 98 });

    return (await value(BATTERY, 'BatteryLevel')) === 98;
}, 180000);
await mock(1, '/battery', { pct: 100 });
await waitFor('the robot reports it is not cleaning', async () => (await isActive()) === 0);

console.log('\n# Start and stop');
await setValue(ROBOT, FAN.active, 1);
await waitFor('the robot starts cleaning after Active=1', async () => (await isActive()) === 1 && (await phase(1)) === 'run');
await waitFor('the fan shows blowing air while cleaning', async () => (await value(ROBOT, FAN.state)) === 2);
await setValue(ROBOT, FAN.active, 0);
await waitFor('the robot stops after Active=0', async () => (await isActive()) === 0);
await waitFor('the robot docks 5 seconds later (the second off action)', async () => (await mock(1, '/status')).state.cleanMissionStatus.phase === 'charge');

console.log('\n# Turning on again before the dock of the last "off" arrives');
await setValue(ROBOT, FAN.active, 1);
await waitFor('cleaning again', async () => (await phase(1)) === 'run');
await setValue(ROBOT, FAN.active, 0);
await sleep(2000);
await setValue(ROBOT, FAN.active, 1);
await waitFor('the robot cleans again', async () => (await phase(1)) === 'run');
await expectStays('the old dock does not interrupt the new clean', async () => (await phase(1)) === 'run' && (await isActive()) === 1, 8000);
await setValue(ROBOT, FAN.active, 0);
await waitFor('docked again', async () => (await phase(1)) === 'charge', 60000);

console.log('\n# Rapid toggling');
for (let i = 0; i < 20; i++) {
    await setValue(ROBOT, FAN.active, i % 2 === 0 ? 1 : 0);
}
await waitFor('the robot ends up docked after 20 quick toggles', async () => (await phase(1)) === 'charge' && (await isActive()) === 0, 60000);

console.log('\n# Stuck and errors');
await mock(1, '/stuck', { code: 1 });
await waitFor('the stuck sensor turns on', async () => (await value(STUCK, 'MotionDetected')) === true || (await value(STUCK, 'MotionDetected')) === 1);
await waitFor('the log says why the robot is stuck', async () => logSince(60).includes('Left wheel off floor'));
await mock(1, '/clear-error');
await waitFor('the stuck sensor turns off again', async () => !(await value(STUCK, 'MotionDetected')));
await mock(1, '/error', { code: 32, phase: 'pause' });
await waitFor('error 32 is explained in the log', async () => logSince(60).includes('Smart map problem'));
await mock(1, '/error', { code: 999, phase: 'stuck' });
await waitFor('an unknown error code is logged without breaking anything', async () => logSince(60).includes('error 999'));
await mock(1, '/clear-error');

console.log('\n# Battery');
await mock(1, '/battery', { pct: 12 });
await waitFor('a low battery is shown', async () => (await value(BATTERY, 'BatteryLevel')) === 12 && (await value(BATTERY, 'StatusLowBattery')) === 1);
await mock(1, '/battery', { pct: 100 });
await waitFor('a full battery is shown', async () => (await value(BATTERY, 'BatteryLevel')) === 100);

console.log('\n# Broken messages from the robot');
const lastKnown = await value(BATTERY, 'BatteryLevel');

for (const payload of ['not json at all', '', 'null', '{"state":null}', '{"state":{"reported":{"batPct":"abc","cleanMissionStatus":null}}}']) {
    await mock(1, '/raw', { payload });
}
await mock(1, '/raw-state', { state: { batPct: null } });
await sleep(1500);
if ((await value(BATTERY, 'BatteryLevel')) !== lastKnown) {
    throw new Error('A message without a usable battery level changed the battery level');
}
await mock(1, '/battery', { pct: 64 });
await waitFor('the plugin still follows the robot after broken messages', async () => (await value(BATTERY, 'BatteryLevel')) === 64);
await mock(1, '/battery', { pct: 100 });

console.log('\n# Cleaning power (fan speed)');
for (const [speed, expected] of [[20, { carpetBoost: false, vacHigh: false }], [50, { carpetBoost: true, vacHigh: false }], [90, { carpetBoost: false, vacHigh: true }]]) {
    await setValue(ROBOT, 'RotationSpeed', speed);
    await waitFor(`the slider at ${speed} sets carpetBoost=${expected.carpetBoost}, vacHigh=${expected.vacHigh}`, async () => {
        const { state } = await mock(1, '/status');

        return state.carpetBoost === expected.carpetBoost && state.vacHigh === expected.vacHigh;
    });
}

console.log('\n# The connection drops and comes back');
await mock(1, '/drop');
await waitFor('the plugin reconnects after a dropped connection', async () => {
    await mock(1, '/battery', { pct: 77 });

    return (await value(BATTERY, 'BatteryLevel')) === 77;
}, 60000);

await mock(1, '/offline', { seconds: 20 });
// Turning "off" is a harmless probe: a docked robot ignores it.
await waitFor('HomeKit answers "no response" while the robot is gone', () => setValue(ROBOT, FAN.active, 0), 30000);
await mock(1, '/battery', { pct: 55 });
await waitFor('the robot is back within 90 seconds (the plugin waits 30 seconds after the first storm)', async () => {
    await mock(1, '/battery', { pct: 55 });

    return (await value(BATTERY, 'BatteryLevel')) === 55;
}, 90000);
await waitFor('a command is accepted again', async () => !(await setValue(ROBOT, FAN.active, 0)));

console.log('\nEnd-to-end check passed');
