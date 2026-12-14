// Six robots at once: every model profile of the mock, in one Homebridge.
// Start the stack with `docker compose --profile fleet up -d --build` (see `docker-compose.yml`), then run this script.
// It writes the six robots into the plugin config through the Homebridge UI API and restarts Homebridge.

import { ROBOTS, expectStays, logSince, mock, phase, robotConfig, service, setRobots, setValue, sleep, value, waitFor } from './lib/e2e.mjs';

const bySku = Object.fromEntries(ROBOTS.map((robot) => [robot.model, robot]));
const isOn = async (robot) => (await value(robot.name, 'Active')) === 1;

// A run that was stopped half-way can leave robots paused. Start from docked robots.
for (const robot of ROBOTS) {
    await mock(robot.n, '/clear-error').catch(() => undefined);
    await mock(robot.n, '/command', { command: 'dock' }).catch(() => undefined);
}
await sleep(2000);
await setRobots(ROBOTS.map(robotConfig), { manualDiscovery: true, bin: 'filter:contact' });

console.log('\n# Every model shows up with the right services');
for (const robot of ROBOTS) {
    await waitFor(`${robot.name} shows up and answers`, async () => (await value(robot.name, 'Active')) === 0, 120000);
}
const hasSlider = async (robot) => (await service(robot.name)).serviceCharacteristics.some((c) => c.type === 'RotationSpeed');
const hasBinSensor = async (robot) => (await service(`${robot.name} Bin Contact`)) !== undefined;

for (const robot of ROBOTS) {
    // 690: no carpet boost, so no cleaning power slider. m6: pad wetness slider. The bin sensors only show on robots without rooms (default setting).
    const slider = robot.model !== '690';
    const bin = ['980', '690'].includes(robot.model);

    if ((await hasSlider(robot)) !== slider) {
        throw new Error(`${robot.name}: cleaning power slider should be ${slider ? 'there' : 'missing'}`);
    }
    if ((await hasBinSensor(robot)) !== bin) {
        throw new Error(`${robot.name}: bin sensor should be ${bin ? 'there' : 'missing'}`);
    }
}
console.log('ok: sliders and bin sensors match the models');

console.log('\n# All six clean at the same time');
await Promise.all(ROBOTS.map((robot) => setValue(robot.name, 'Active', 1)));
for (const robot of ROBOTS) {
    await waitFor(`${robot.name} is cleaning`, async () => (await phase(robot.n)) === 'run' && (await isOn(robot)));
}
await Promise.all(ROBOTS.map((robot) => setValue(robot.name, 'Active', 0)));
for (const robot of ROBOTS) {
    await waitFor(`${robot.name} docks again`, async () => (await phase(robot.n)) === 'charge', 60000);
}

console.log('\n# A problem on one robot stays on that robot');
await mock(bySku['980'].n, '/stuck', { code: 2 });
await waitFor('the 980 reports it is stuck', async () => Boolean(await value('Roomba 980 Stuck', 'MotionDetected')));
for (const robot of ROBOTS.filter((r) => r.model !== '980')) {
    if (await value(`${robot.name} Stuck`, 'MotionDetected')) {
        throw new Error(`${robot.name} shows a stuck robot that is fine`);
    }
}
await mock(bySku['980'].n, '/clear-error');
await mock(bySku['980'].n, '/bin', { full: true });
await waitFor('a full bin shows on the 980', async () => (await value('Roomba 980 Bin Contact', 'ContactSensorState')) === 1);
await mock(bySku['690'].n, '/bin', { full: true });
await waitFor('a full bin shows on the 690', async () => (await value('Roomba 690 Bin Contact', 'ContactSensorState')) === 1);
await mock(bySku['980'].n, '/bin', { full: false });
await mock(bySku['690'].n, '/bin', { full: false });
await mock(bySku.m6.n, '/tank', { pct: 0 });
await sleep(1000);
console.log('ok: an empty Braava tank does not break the plugin');

console.log('\n# One robot goes away, the others keep working');
await mock(bySku.s9.n, '/offline', { seconds: 15 });
await waitFor('the s9 answers "no response"', () => setValue('Roomba s9', 'Active', 0), 30000);
await setValue('Roomba j7', 'Active', 1);
await waitFor('the j7 still starts', async () => (await phase(bySku.j7.n)) === 'run');
await setValue('Roomba j7', 'Active', 0);
await waitFor('the s9 comes back by itself', async () => !(await setValue('Roomba s9', 'Active', 0)), 120000);

console.log('\n# Rooms on two robots with a map');
for (const robot of [bySku.j7, bySku.s9]) {
    const { state } = await mock(robot.n, '/status');
    const [[pmapId, version]] = Object.entries(state.pmaps[0]);

    // The user cleans two rooms from the iRobot app; the plugin learns the rooms from that mission.
    const regions = [{ region_id: '1', type: 'rid' }, { region_id: '2', type: 'rid' }];

    await mock(robot.n, '/command', { command: 'start', pmap_id: pmapId, user_pmapv_id: version, ordered: 1, regions });
    await waitFor(`the rooms of ${robot.name} become switches named after the robot`, async () => (await service(`${robot.name} Room 2`)) !== undefined);
    await mock(robot.n, '/command', { command: 'dock' });
}

const room = await service('Roomba j7 Room 2');

await waitFor('room switches are Switch services', async () => room.type === 'Switch');
await setValue('Roomba j7 Room 2', 'On', 1);
await waitFor('the j7 room mode is on', async () => (await value('Roomba j7', 'TargetFanState')) === 0);
await setValue('Roomba j7', 'Active', 1);
await waitFor('the j7 cleans only room 2', async () => {
    const { state } = await mock(bySku.j7.n, '/status');

    return state.cleanMissionStatus.phase === 'run' && JSON.stringify(state.lastCommand.regions) === JSON.stringify([{ region_id: '2', type: 'rid' }]);
});
await setValue('Roomba j7', 'Active', 0);
await waitFor('the j7 docks again', async () => (await phase(bySku.j7.n)) === 'charge', 60000);

console.log('\n# The map changes while the plugin still has the old version (error 32)');
await mock(bySku.j7.n, '/bump-map');
await sleep(1500);
await setValue('Roomba j7', 'Active', 1);
await waitFor('the room clean works after a map change, because the plugin refreshed the version', async () => (await phase(bySku.j7.n)) === 'run');
await expectStays('no error 32 after the refresh', async () => (await mock(bySku.j7.n, '/status')).state.cleanMissionStatus.error === 0, 3000);
await setValue('Roomba j7', 'Active', 0);

console.log('\n# A robot that is removed from the config disappears');
const m6 = bySku.m6;

await setRobots(ROBOTS.filter((robot) => robot !== m6).map(robotConfig), { manualDiscovery: true, bin: 'filter:contact' });
await waitFor('the other robots come back', async () => (await service('Roomba j7')) !== undefined, 120000);
await waitFor('the removed robot is gone from HomeKit', async () => (await service(m6.name)) === undefined, 30000);
console.log('ok: the cached accessory of the removed robot is gone');
await setRobots(ROBOTS.map(robotConfig), { manualDiscovery: true, bin: 'filter:contact' });
await waitFor('the robot returns when it is added again', async () => (await value(m6.name, 'Active')) === 0, 120000);

console.log('\n# Nothing crashed');
const log = logSince(900);

for (const bad of ['Unhandled', 'TypeError', 'uncaughtException', 'Cannot read properties']) {
    if (log.includes(bad)) {
        throw new Error(`The Homebridge log contains "${bad}"`);
    }
}
console.log('ok: no crashes in the log');
console.log('\nFleet check passed');
