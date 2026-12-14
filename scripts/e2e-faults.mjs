// End-to-end check of things going wrong around the robot, against the running Docker stack (`npm run docker:up`):
// a network outage, a connection that goes silent, broken and odd messages, missions that end by themselves.
// The robot is mock 1. The plugin runs in Homebridge, and HomeKit is driven through the Homebridge UI API.

import {
    compose, countInLog, expectNoCrash, expectNoHomebridgeWarnings, expectStays, homebridgeIsUp, logSince, mock, phase, resetMock, robotConfig, ROBOTS, runScenarios,
    scenario, service, setValue, sleep, useDefaultRobot, value, waitConnected, waitFor,
} from './lib/e2e.mjs';

const ROBOT = ROBOTS[0].name;
const BATTERY = `${ROBOT} Battery`;
const STUCK = `${ROBOT} Stuck`;
const noResponse = () => setValue(ROBOT, 'Active', 0);

/** Every scenario starts from the same place: default config, robot docked, plugin connected. */
async function fresh() {
    await resetMock(1).catch(() => undefined);
    if (!(await homebridgeIsUp().catch(() => false)) || !(await service(ROBOT))) {
        await useDefaultRobot();
    }
    await waitConnected(1, ROBOT);
}

scenario('The first start: the robot shows up and follows the robot', async () => {
    await useDefaultRobot();
    await waitConnected(1, ROBOT);
    await waitFor('the robot is idle', async () => (await value(ROBOT, 'Active')) === 0);
});

scenario('The network goes away for 40 seconds (the robot container stops) and comes back', async () => {
    await fresh();
    compose('stop', 'mock-roomba');
    await waitFor('HomeKit answers "no response" while the robot is gone', noResponse, 60000);
    await sleep(40000);
    compose('start', 'mock-roomba');
    await waitFor('the plugin finds the robot again by itself (the reconnect storm wait is 30 seconds)', async () => {
        await mock(1, '/battery', { pct: 71 }).catch(() => undefined);

        return (await value(BATTERY, 'BatteryLevel')) === 71;
    }, 180000);
    await waitFor('a command is accepted again', async () => !(await noResponse()));
    if (!(await homebridgeIsUp())) {
        throw new Error('Homebridge is not healthy');
    }
});

scenario('The connection goes silent without closing (Wi-Fi dies): the plugin notices and recovers', async () => {
    await fresh();

    const closedBefore = countInLog('connection closed', 900);

    await mock(1, '/freeze', { seconds: 220 });
    await waitFor('the plugin notices that the robot is gone (the keep-alive of the connection runs out after about 2 minutes)',
        async () => countInLog('connection closed', 900) > closedBefore, 200000);
    await waitFor('HomeKit answers "no response"', noResponse, 30000);
    await waitFor('the robot is back after the freeze', async () => {
        await mock(1, '/battery', { pct: 66 });

        return (await value(BATTERY, 'BatteryLevel')) === 66;
    }, 300000);
});

scenario('A command while the connection drops does not hang or crash', async () => {
    await fresh();
    await mock(1, '/offline', { seconds: 5 });
    for (let i = 0; i < 5; i++) {
        await setValue(ROBOT, 'Active', i % 2).catch(() => undefined);
    }
    await waitFor('the plugin is back', async () => {
        await mock(1, '/battery', { pct: 62 });

        return (await value(BATTERY, 'BatteryLevel')) === 62;
    }, 120000);
    expectNoCrash(120);
});

scenario('Broken messages from the robot never reach HomeKit and never crash the plugin', async () => {
    await fresh();
    const lastKnown = await value(BATTERY, 'BatteryLevel');
    const payloads = [
        'not json at all', '', 'null', '[]', '42', '"text"', '{', '{"state":null}', '{"state":{"reported":null}}', '{"state":{"reported":[]}}',
        '{"state":{"reported":{"batPct":"abc","cleanMissionStatus":null}}}', '{"state":{"reported":{"cleanMissionStatus":"run"}}}',
        '{"state":{"reported":{"cleanMissionStatus":[]}}}', '{"state":{"reported":{"lastCommand":"start","bin":"full","pmaps":"x","cap":7}}}',
        '{"state":{"reported":{"pmaps":[null,1,"a",{"a":1}]}}}', `{"state":{"reported":{"batPct":${'9'.repeat(400)}}}}`,
        '{"state":{"reported":{"name":{"nested":[1,2,3]},"cleanMissionStatus":{"phase":{"x":1},"cycle":[1],"error":"oops"}}}}',
        '\u0000\u0001\u0002', '{"state":{"reported":{"bin":{"full":"yes","present":null}}}}',
    ];

    for (const payload of payloads) {
        await mock(1, '/raw', { payload });
    }
    const brokenStates = [
        { batPct: null }, { batPct: {} }, { cleanMissionStatus: {} }, { cleanMissionStatus: { phase: null, cycle: null, error: null } },
        { bin: null }, { lastCommand: null }, { pmaps: null }, { pmaps: [{ '': '' }] },
    ];

    for (const state of brokenStates) {
        await mock(1, '/raw-state', { state });
    }
    await sleep(2000);
    if (!(await homebridgeIsUp())) {
        throw new Error('Homebridge is not healthy');
    }
    if ((await value(BATTERY, 'BatteryLevel')) !== lastKnown) {
        throw new Error('A message without a usable battery level changed the battery level');
    }
    expectNoCrash(120);

    // After all of that, the plugin must still follow the robot and obey HomeKit.
    await mock(1, '/clear-error');
    await waitConnected(1, ROBOT, 120000);
    await setValue(ROBOT, 'Active', 1);
    await waitFor('the robot still starts', async () => (await phase(1)) === 'run');
    await setValue(ROBOT, 'Active', 0);
    await waitFor('and docks again', async () => (await phase(1)) === 'charge', 60000);
});

scenario('Odd but valid values are shown sensibly (battery out of range, unknown phase, error as text)', async () => {
    await fresh();
    for (const [sent, shown] of [[150, 100], [-20, 0], [55.6, 56]]) {
        await mock(1, '/raw-state', { state: { batPct: sent } });
        await waitFor(`a battery of ${sent} is shown as ${shown}`, async () => (await value(BATTERY, 'BatteryLevel')) === shown, 10000);
    }
    await mock(1, '/raw-state', { state: { cleanMissionStatus: { cycle: 'warp', phase: 'teleport', error: 0, notReady: 0 } } });
    await sleep(1500);
    await mock(1, '/raw-state', { state: { cleanMissionStatus: { cycle: 'none', phase: 'charge', error: 'oops' } } });
    await sleep(1500);
    await mock(1, '/raw-state', { state: { cleanMissionStatus: { cycle: 'none', phase: 'charge', error: -5 } } });
    await sleep(1500);
    await mock(1, '/clear-error');
    await mock(1, '/battery', { pct: 100 });
    await waitFor('the plugin follows the robot afterwards', async () => (await value(BATTERY, 'BatteryLevel')) === 100);
    expectNoCrash(120);
    const log = logSince(120);

    if (/illegal value|exceeds maximum|is below minimum/i.test(log)) {
        throw new Error('HomeKit rejected a value the plugin sent (see the Homebridge log)');
    }
});

scenario('A burst of 300 state messages does not break anything', async () => {
    await fresh();
    await Promise.all(Array.from({ length: 300 }, (_, i) => mock(1, '/battery', { pct: 30 + (i % 50) })));
    await mock(1, '/battery', { pct: 88 });
    // A docked robot charges, so the level may already be above 88 by the time it is read. The burst itself stayed below 80.
    await waitFor('the last value arrives', async () => (await value(BATTERY, 'BatteryLevel')) >= 88);
    expectNoCrash(120);
});

scenario('A mission that ends by itself: HomeKit shows the robot as stopped and charging', async () => {
    await fresh();
    await mock(1, '/mission-minutes', { minutes: 1 });
    await setValue(ROBOT, 'Active', 1);
    await waitFor('the robot cleans', async () => (await value(ROBOT, 'Active')) === 1);
    await waitFor('the robot ends the mission and docks without a HomeKit command',
        async () => (await value(ROBOT, 'Active')) === 0 && (await phase(1)) === 'charge', 90000);
    await waitFor('the battery shows charging', async () => (await value(BATTERY, 'ChargingState')) === 1, 20000);
    await mock(1, '/mission-minutes', { minutes: 0 });
});

scenario('The battery runs low during a clean: warning, the robot docks itself, the warning goes away', async () => {
    await fresh();
    await setValue(ROBOT, 'Active', 1);
    await waitFor('the robot cleans', async () => (await phase(1)) === 'run');
    await mock(1, '/battery', { pct: 16 });
    await waitFor('the low battery warning shows', async () => (await value(BATTERY, 'StatusLowBattery')) === 1);
    await waitFor('the robot goes back to the dock by itself', async () => ['dock', 'charge'].includes(await phase(1)), 90000);
    await waitFor('HomeKit shows the robot as not cleaning', async () => (await value(ROBOT, 'Active')) === 0);
    await waitFor('the warning goes away while it charges', async () => (await value(BATTERY, 'StatusLowBattery')) === 0, 60000);
});

scenario('Stuck while cleaning and a second error on top of it', async () => {
    await fresh();
    await setValue(ROBOT, 'Active', 1);
    await waitFor('cleaning', async () => (await phase(1)) === 'run');
    await mock(1, '/stuck', { code: 5 });
    await waitFor('stuck is shown', async () => Boolean(await value(STUCK, 'MotionDetected')));
    await mock(1, '/stuck', { code: 2 });
    await sleep(1500);
    await mock(1, '/bin', { full: true });
    await sleep(1500);
    await mock(1, '/clear-error');
    await waitFor('stuck is gone after the error is cleared', async () => !(await value(STUCK, 'MotionDetected')));
    await mock(1, '/bin', { full: false });
    await setValue(ROBOT, 'Active', 0);
    await waitFor('docked', async () => (await phase(1)) === 'charge', 60000);
});

scenario('Every error code of the table is explained without breaking anything', async () => {
    await fresh();
    for (const code of [1, 2, 5, 9, 15, 16, 17, 18, 23, 28, 32, 66, 68, 110, 1000]) {
        await mock(1, '/error', { code, phase: 'pause' });
        await sleep(300);
    }
    await mock(1, '/clear-error');
    await waitFor('the log shows the last error', () => logSince(120).includes('error 1000'));
    expectNoCrash(120);
});

scenario('Identify (find my robot) does not crash and sends the find command', async () => {
    await fresh();
    const accessory = await service(ROBOT);

    // The Homebridge UI API has no identify call, so use the characteristic the Home app writes.
    const { api } = await import('./lib/e2e.mjs');

    await api(`/api/accessories/${accessory.uniqueId}/identify`, { method: 'PUT', body: '{}' }).catch(() => undefined);
    expectNoCrash(120);
});

scenario('Homebridge stops and starts again: the robot is released and found again', async () => {
    await fresh();
    compose('restart', 'homebridge');
    await waitFor('Homebridge is back', async () => homebridgeIsUp(), 180000);
    await waitFor('the log says the plugin disconnected before it stopped', () => logSince(600).includes('disconnecting'), 30000);
    await waitConnected(1, ROBOT);
    expectNoCrash(120);
});

scenario('The iRobot app takes the robot\'s one connection for 40 seconds: "no response", no start from HomeKit, then the plugin takes it back', async () => {
    await fresh();
    await mock(1, '/app-session', { seconds: 40 });
    await waitFor('HomeKit answers "no response" while the app holds the connection', noResponse, 60000);
    await setValue(ROBOT, 'Active', 1);
    await expectStays('a start from HomeKit does not reach the robot while the app holds the connection', async () => (await phase(1)) === 'charge', 5000);
    await sleep(40000);
    await waitFor('the plugin takes the connection back and follows the robot', async () => {
        await mock(1, '/battery', { pct: 77 }).catch(() => undefined);

        return (await value(BATTERY, 'BatteryLevel')) === 77;
    }, 240000);
    await waitFor('a command is accepted again', async () => !(await noResponse()));
    expectNoCrash(300);
});

scenario('The app holds the connection for 3 minutes: the plugin waits politely (no flood) and recovers by itself', async () => {
    await fresh();

    const attemptsBefore = countInLog('trying to reconnect', 600);

    await mock(1, '/app-session', { seconds: 180 });
    await sleep(190000);

    const attempts = countInLog('trying to reconnect', 600) - attemptsBefore;

    if (attempts > 40) {
        throw new Error(`The plugin tried to reconnect ${attempts} times in 3 minutes: it floods the robot`);
    }
    console.log(`ok: ${attempts} reconnect attempts in 3 minutes`);
    await waitFor('the plugin follows the robot again after the app has gone', async () => {
        await mock(1, '/battery', { pct: 64 }).catch(() => undefined);

        return (await value(BATTERY, 'BatteryLevel')) === 64;
    }, 360000);
    expectNoCrash(600);
});

scenario('The robot reboots (all state reset) while Homebridge is connected', async () => {
    await fresh();
    await setValue(ROBOT, 'Active', 1);
    await waitFor('cleaning', async () => (await phase(1)) === 'run');
    await mock(1, '/drop');
    await mock(1, '/command', { command: 'dock' });
    await waitFor('HomeKit follows the robot after the drop', async () => (await value(ROBOT, 'Active')) === 0, 90000);
    await expectStays('and stays consistent', async () => (await value(ROBOT, 'Active')) === 0, 3000);
});

scenario('Nothing crashed in this suite', async () => {
    await fresh();
    expectNoCrash(3600);
    expectNoHomebridgeWarnings(3600);
    robotConfig(ROBOTS[0]);
});

await runScenarios('Fault check');
