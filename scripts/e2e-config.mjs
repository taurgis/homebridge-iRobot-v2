// End-to-end check of the plugin settings and of start-up problems, against the running Docker stack (`npm run docker:up`).
// Each scenario writes a config through the Homebridge UI API, restarts Homebridge and looks at what HomeKit shows, the
// same way a user would after editing `config.json`. The robot is mock 1 (see `tools/mock-roomba/README.md`).

import {
    ROBOTS, countInLog, expectNoCrash, expectStays, hasCharacteristic, homebridgeIsUp, logSince, mock, phase, resetMock, robotConfig,
    runScenarios, scenario, service, setPlatform, setValue, sleep, useDefaultRobot, value, waitConnected, waitFor,
} from './lib/e2e.mjs';

const ROBOT = ROBOTS[0].name;
const GOOD = robotConfig(ROBOTS[0]);
const goodConfig = { ...GOOD };

const stillWorks = async () => {
    await waitConnected(1, ROBOT);
    await setValue(ROBOT, 'Active', 1);
    await waitFor('the robot cleans', async () => (await phase(1)) === 'run');
    await setValue(ROBOT, 'Active', 0);
    await waitFor('the robot docks again', async () => (await phase(1)) === 'charge', 60000);
};

// --- Problems with the robot entries -------------------------------------------------------------------------------------

scenario('Wrong robot password: logged, no crash, recovers when the password is fixed', async () => {
    await resetMock(1);
    await useDefaultRobot({}, [{ ...goodConfig, password: 'not-the-password' }]);
    await waitFor('the log says the login was refused', () => logSince(120).includes('Bad username or password'), 90000);
    await waitFor('the robot is in HomeKit but answers "no response"', async () => (await service(ROBOT)) !== undefined && await setValue(ROBOT, 'Active', 0), 30000);
    await sleep(15000);
    if (countInLog('trying a different cipher', 120) > 4) {
        throw new Error('The plugin keeps cycling through ciphers for a robot that refuses the password');
    }
    if (!(await homebridgeIsUp())) {
        throw new Error('Homebridge is not healthy');
    }
    await useDefaultRobot();
    await stillWorks();
});

scenario('A robot entry without name, BLID or password is skipped and the others still work', async () => {
    await resetMock(1);
    await useDefaultRobot({}, [
        { name: 'No Password', blid: 'MOCKBLID9991', autoConfig: true },
        { blid: 'MOCKBLID9992', password: 'x', autoConfig: true },
        { name: 'No Blid', password: 'x', autoConfig: true },
        {},
        GOOD,
    ]);
    await waitFor('the log names the skipped robots', () => logSince(120).includes('Skipping configuration for roomba: No Password'));
    if (await service('No Password') || await service('No Blid')) {
        throw new Error('A robot with missing fields got a HomeKit accessory');
    }
    await stillWorks();
    expectNoCrash(120);
});

scenario('A robot that does not answer on the network gets no accessory; the others are not held back', async () => {
    await resetMock(1);
    await useDefaultRobot({}, [{ name: 'Ghost Roomba', blid: 'GHOSTBLID0001', password: 'x', autoConfig: true }, GOOD]);
    await waitFor('the log says the ghost robot did not answer', () => logSince(180).includes('Failed to connect roomba: Ghost Roomba'), 120000);
    if (await service('Ghost Roomba')) {
        throw new Error('An unreachable robot got a HomeKit accessory');
    }
    await stillWorks();
});

scenario('A robot with its address and model in the config needs no discovery', async () => {
    await resetMock(1);
    await useDefaultRobot({}, [{ ...goodConfig, autoConfig: false, ip: '172.28.0.10', model: 'i7' }]);
    await waitFor('the log says the config address is used', () => logSince(120).includes('Using the address and model from the config for roomba: Mock Roomba'));
    await stillWorks();

    // The model can also come from the SKU, and the protocol version from `info.ver`.
    await useDefaultRobot({}, [{ ...goodConfig, autoConfig: false, ip: '172.28.0.10', info: { sku: 'i715020', ver: 3 } }]);
    await stillWorks();
});

scenario('A wrong address in the config: no crash, "no response" in HomeKit, recovers after a fix', async () => {
    await resetMock(1);
    await useDefaultRobot({}, [{ ...goodConfig, autoConfig: false, ip: '172.28.0.99', model: 'i7' }]);
    await waitFor('the robot is in HomeKit but answers "no response"', async () => (await service(ROBOT)) !== undefined && (await setValue(ROBOT, 'Active', 0)), 90000);
    await waitFor('the log says what to check', () => /only one connection at a time|connection error/.test(logSince(240)), 150000);
    if (!(await homebridgeIsUp())) {
        throw new Error('Homebridge is not healthy');
    }
    await useDefaultRobot();
    await stillWorks();
});

scenario('The same robot twice in the config gives one accessory and no crash', async () => {
    await resetMock(1);
    await useDefaultRobot({}, [GOOD, { ...goodConfig, name: 'Mock Roomba Copy' }]);
    await waitFor('the first entry works', () => service(ROBOT));
    await sleep(5000);
    expectNoCrash(120);
    const copies = (await import('./lib/e2e.mjs')).accessories;
    const tiles = (await copies()).filter((a) => a.type === 'Fanv2' && a.serviceName.startsWith('Mock Roomba'));

    if (tiles.length !== 1) {
        throw new Error(`Expected one fan tile for one robot, got ${tiles.map((t) => t.serviceName).join(', ')}`);
    }
    await useDefaultRobot();
    await stillWorks();
});

// --- Platform-level problems --------------------------------------------------------------------------------------------

scenario('No robots and no cloud login: a clear warning and no accessories', async () => {
    await setPlatform({});
    await waitFor('the log says that e-mail and password are missing', () => logSince(120).includes('No email or password provided'));
    expectNoCrash(120);
    await setPlatform({ manualDiscovery: true, roombas: [] });
    await sleep(3000);
    if (await service(ROBOT)) {
        throw new Error('An empty robot list still shows a robot');
    }
    expectNoCrash(120);
    await useDefaultRobot();
    await stillWorks();
});

scenario('A cloud login that cannot work is reported and does not remove the cached robot', async () => {
    await useDefaultRobot();
    await waitConnected(1, ROBOT);
    // No real iRobot account is used: the login must fail, and the robot that was cached before must stay.
    await setPlatform({ manualDiscovery: false, email: 'nobody@example.invalid', password: 'wrong' });
    await waitFor('the log says the login failed', () => logSince(180).includes('Failed to login to iRobot'), 120000);
    if (!(await service(ROBOT))) {
        throw new Error('A failed login removed the cached robot');
    }
    expectNoCrash(180);
    await useDefaultRobot();
    await stillWorks();
});

// --- Options ------------------------------------------------------------------------------------------------------------

scenario('accessoryType: switch and back to fan leaves no duplicate tile', async () => {
    await resetMock(1);
    await useDefaultRobot({ accessoryType: 'switch' });
    await waitConnected(1, ROBOT);
    if ((await service(ROBOT)).type !== 'Switch') {
        throw new Error('The robot is not a Switch');
    }
    await setValue(ROBOT, 'On', 1);
    await waitFor('the switch starts the robot', async () => (await phase(1)) === 'run' && (await value(ROBOT, 'On')) === 1);
    await setValue(ROBOT, 'On', 0);
    await waitFor('the switch stops it again', async () => (await phase(1)) === 'charge', 60000);

    await useDefaultRobot({ accessoryType: 'fan' });
    await waitConnected(1, ROBOT);
    const { accessories } = await import('./lib/e2e.mjs');
    const named = (await accessories()).filter((a) => a.serviceName === ROBOT);

    if (named.length !== 1 || named[0].type !== 'Fanv2') {
        throw new Error(`Expected one Fanv2 tile called ${ROBOT}, got ${named.map((a) => a.type).join(', ')}`);
    }
});

scenario('fanSpeed: false hides the cleaning power slider, and true brings it back', async () => {
    await useDefaultRobot({ fanSpeed: false });
    await waitConnected(1, ROBOT);
    if (await hasCharacteristic(ROBOT, 'RotationSpeed')) {
        throw new Error('The slider is still there with fanSpeed: false');
    }
    await useDefaultRobot({ fanSpeed: true });
    await waitConnected(1, ROBOT);
    await waitFor('the slider is back', () => hasCharacteristic(ROBOT, 'RotationSpeed'));
});

scenario('hideStuckSensor and the bin options decide which sensors exist', async () => {
    await resetMock(1);
    await useDefaultRobot({ hideStuckSensor: true, bin: 'filter:contact:motion', ignoreMultiRoomBin: false });
    await waitConnected(1, ROBOT);
    if (await service(`${ROBOT} Stuck`)) {
        throw new Error('The stuck sensor shows with hideStuckSensor: true');
    }
    for (const sensor of ['Bin Filter', 'Bin Contact', 'Bin Motion']) {
        if (!(await service(`${ROBOT} ${sensor}`))) {
            throw new Error(`${sensor} is missing`);
        }
    }
    await mock(1, '/bin', { full: true });
    await waitFor('all three bin sensors show a full bin', async () =>
        (await value(`${ROBOT} Bin Filter`, 'FilterChangeIndication')) === 1 &&
        (await value(`${ROBOT} Bin Contact`, 'ContactSensorState')) === 1 &&
        Boolean(await value(`${ROBOT} Bin Motion`, 'MotionDetected')));
    await mock(1, '/bin', { full: false });
    await waitFor('and all three show an empty bin again', async () => (await value(`${ROBOT} Bin Contact`, 'ContactSensorState')) === 0);

    await useDefaultRobot({ bin: 'none', ignoreMultiRoomBin: false });
    await waitConnected(1, ROBOT);
    for (const sensor of ['Bin Filter', 'Bin Contact', 'Bin Motion']) {
        if (await service(`${ROBOT} ${sensor}`)) {
            throw new Error(`${sensor} stays with bin: none`);
        }
    }
    if (!(await service(`${ROBOT} Stuck`))) {
        throw new Error('The stuck sensor did not come back with hideStuckSensor: false');
    }

    // The i7 has rooms, so with the default `ignoreMultiRoomBin: true` it gets no bin sensors at all.
    await useDefaultRobot({ bin: 'contact' });
    await waitConnected(1, ROBOT);
    if (await service(`${ROBOT} Bin Contact`)) {
        throw new Error('A robot with rooms shows a bin sensor although ignoreMultiRoomBin is true');
    }
});

scenario('lowBattery: the warning follows the setting, and a charging robot never warns', async () => {
    await resetMock(1);
    await useDefaultRobot({ lowBattery: 50 });
    await waitConnected(1, ROBOT);
    const battery = `${ROBOT} Battery`;

    await mock(1, '/battery', { pct: 40 });
    await waitFor('a docked, charging robot at 40% does not warn', async () => (await value(battery, 'BatteryLevel')) === 40 && (await value(battery, 'StatusLowBattery')) === 0);
    await setValue(ROBOT, 'Active', 1);
    await waitFor('the same robot warns while it is cleaning', async () => (await value(battery, 'StatusLowBattery')) === 1);
    await setValue(ROBOT, 'Active', 0);
    await waitFor('docked again', async () => (await phase(1)) === 'charge', 60000);

    await resetMock(1);
    await useDefaultRobot({ lowBattery: 0 });
    await waitConnected(1, ROBOT);
    await setValue(ROBOT, 'Active', 1);
    await mock(1, '/battery', { pct: 16 });
    await waitFor('lowBattery: 0 never warns', async () => (await value(battery, 'BatteryLevel')) === 16);
    await expectStays('no warning at 16%', async () => (await value(battery, 'StatusLowBattery')) === 0, 3000);
    await setValue(ROBOT, 'Active', 0);
    await waitFor('docked again', async () => (await phase(1)) === 'charge', 60000);
});

scenario('offAction decides what "off" does', async () => {
    const off = async () => {
        await setValue(ROBOT, 'Active', 1);
        await waitFor('cleaning', async () => (await phase(1)) === 'run');
        await setValue(ROBOT, 'Active', 0);
    };

    // `stop:none`: the robot stops and stays where it is.
    await resetMock(1);
    await useDefaultRobot({ offAction: 'stop:none' });
    await waitConnected(1, ROBOT);
    await off();
    await waitFor('the robot stops', async () => (await phase(1)) === 'stop');
    await expectStays('and it does not dock afterwards', async () => (await phase(1)) === 'stop', 8000);

    // `pause:none`: the robot pauses, and can be resumed.
    await resetMock(1);
    await useDefaultRobot({ offAction: 'pause:none' });
    await waitConnected(1, ROBOT);
    await off();
    // The mock reports a paused robot as phase `stop`, like the real firmware (`pause` is a command, not a phase).
    await waitFor('the robot pauses', async () => (await phase(1)) === 'stop' && (await mock(1, '/status')).state.lastCommand?.command === 'pause');
    await expectStays('and it does not dock afterwards', async () => (await phase(1)) === 'stop', 8000);

    // `stop:find`: stop, then beep.
    await resetMock(1);
    await useDefaultRobot({ offAction: 'stop:find' });
    await waitConnected(1, ROBOT);
    await off();
    await waitFor('the robot stops and is asked to find itself', async () => {
        const { state } = await mock(1, '/status');

        return state.cleanMissionStatus.phase === 'stop' && state.lastCommand?.command === 'find';
    }, 20000);
    await mock(1, '/command', { command: 'dock' });

    // A value nobody understands falls back to `pause:dock`.
    await resetMock(1);
    await useDefaultRobot({ offAction: 'explode:now' });
    await waitConnected(1, ROBOT);
    await off();
    await waitFor('the default off action (pause, then dock) is used', async () => (await phase(1)) === 'charge', 60000);
});

scenario('status: true and false override what HomeKit shows as active', async () => {
    await resetMock(1);
    await useDefaultRobot({ status: 'false' });
    await waitConnected(1, ROBOT);
    await mock(1, '/command', { command: 'start' });
    await waitFor('the robot cleans', async () => (await phase(1)) === 'run');
    await expectStays('but HomeKit shows it as not active (status: false)', async () => (await value(ROBOT, 'Active')) === 0, 4000);
    await mock(1, '/command', { command: 'dock' });

    await resetMock(1);
    await useDefaultRobot({ status: 'true' });
    await waitConnected(1, ROBOT);
    await waitFor('HomeKit shows a docked robot as active (status: true)', async () => (await value(ROBOT, 'Active')) === 1);

    await resetMock(1);
    await useDefaultRobot({ status: 'inverted:phase:charge' });
    await waitConnected(1, ROBOT);
    await mock(1, '/command', { command: 'start' });
    await waitFor('with an inverted pattern a running robot is active', async () => (await value(ROBOT, 'Active')) === 1);
    await mock(1, '/command', { command: 'dock' });
    await waitFor('and a charging robot is not', async () => (await value(ROBOT, 'Active')) === 0, 60000);
});

scenario('Settings with wrong values fall back to the defaults', async () => {
    await resetMock(1);
    await useDefaultRobot({
        accessoryType: 'bogus', lowBattery: 'abc', bin: 'banana', status: 42, eveStatus: ['x'], offAction: 7, fanSpeed: 'yes', hideStuckSensor: 'no',
    });
    await stillWorks();
    if ((await service(ROBOT)).type !== 'Fanv2') {
        throw new Error('A wrong accessoryType did not fall back to the fan');
    }
    expectNoCrash(120);
});

scenario('disableMultiRoom removes the room switches and brings back the bin sensors', async () => {
    await resetMock(1);
    await useDefaultRobot({});
    await waitConnected(1, ROBOT);
    const { state } = await mock(1, '/status');
    const [[pmapId, version]] = Object.entries(state.pmaps[0]);
    const regions = [{ region_id: '1', type: 'rid' }, { region_id: '2', type: 'rid' }];

    await mock(1, '/command', { command: 'start', pmap_id: pmapId, user_pmapv_id: version, ordered: 1, regions });
    await waitFor('the rooms become switches', async () => (await service(`${ROBOT} Room 2`)) !== undefined);
    await mock(1, '/command', { command: 'dock' });
    await waitFor('docked', async () => (await phase(1)) === 'charge', 60000);

    await useDefaultRobot({ disableMultiRoom: true });
    await waitConnected(1, ROBOT);
    await waitFor('the room switches are gone', async () => (await service(`${ROBOT} Room 2`)) === undefined);
    await waitFor('the robot is treated as one without rooms and gets the bin sensor', async () => (await service(`${ROBOT} Bin Contact`)) !== undefined);
    if (await hasCharacteristic(ROBOT, 'TargetFanState')) {
        throw new Error('The room mode switch is still there');
    }
    await stillWorks();
});

scenario('A restart keeps one tile per robot and the robot state is refreshed', async () => {
    await resetMock(1);
    await useDefaultRobot();
    await waitConnected(1, ROBOT);
    await mock(1, '/battery', { pct: 61 });
    await waitFor('battery 61 is shown', async () => (await value(`${ROBOT} Battery`, 'BatteryLevel')) === 61);
    // Same config again: a plain restart with the accessory in the cache.
    await useDefaultRobot();
    await waitConnected(1, ROBOT);
    await mock(1, '/battery', { pct: 37 });
    await waitFor('the robot state is shown after the restart', async () => (await value(`${ROBOT} Battery`, 'BatteryLevel')) === 37);
    await waitFor('the log says the cached accessory was restored', () => logSince(180).includes('Restoring existing accessory from cache'));
    await mock(1, '/battery', { pct: 100 });
});

scenario('Nothing crashed in this suite', async () => {
    await useDefaultRobot();
    expectNoCrash(3600);
});

await runScenarios('Config check');
