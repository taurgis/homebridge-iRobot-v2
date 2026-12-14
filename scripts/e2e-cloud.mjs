// End-to-end check of the iRobot cloud login, against the running Docker stack (`npm run docker:up`).
// The mock robot also plays the iRobot cloud (the Gigya login and the robot list, `tools/mock-roomba/cloud.mjs`). Inside
// the Homebridge container the real host names lead to it, so the plugin runs its real login code. The scenarios put the
// cloud in a good or a bad state through the control API of mock 1 and look at what Homebridge and HomeKit do.

import {
    expectNoCrash, logSince, mock, phase, resetMock, ROBOTS, runScenarios, scenario, service, setPlatform, setValue, sleep,
    useDefaultRobot, waitConnected, waitFor,
} from './lib/e2e.mjs';

const ROBOT = ROBOTS[0].name;
const EMAIL = 'mock@example.com';
const CLOUD_PASSWORD = 'mock-cloud-password';
const ROBOT_PASSWORD = 'mock-password';
const MY_ROBOT = { blid: ROBOTS[0].blid, name: ROBOT, password: ROBOT_PASSWORD };

/** A cloud login with the good account (the robots come from the cloud, so none are written in the config). */
const useCloud = (extra = {}) => setPlatform({ manualDiscovery: false, email: EMAIL, password: CLOUD_PASSWORD, ...extra });

/** Put the mock cloud back to its normal state: the good account, the one robot, every service answering. */
const resetCloud = () => mock(1, '/cloud', { reset: true, email: EMAIL, password: CLOUD_PASSWORD, robots: [MY_ROBOT] });

const stillWorks = async () => {
    await waitConnected(1, ROBOT);
    await setValue(ROBOT, 'Active', 1);
    await waitFor('the robot cleans', async () => (await phase(1)) === 'run');
    await setValue(ROBOT, 'Active', 0);
    await waitFor('the robot docks again', async () => (await phase(1)) === 'charge', 60000);
};

/** Secrets must never reach the Homebridge log: neither the account password nor a robot's local password. */
const expectNoSecretsInLog = (seconds = 300) => {
    const log = logSince(seconds);

    for (const secret of [CLOUD_PASSWORD, ROBOT_PASSWORD]) {
        if (log.includes(secret)) {
            throw new Error('The Homebridge log contains a password');
        }
    }
    console.log('ok: no passwords in the log');
};

/** The robot is cached from an earlier run; a failed login must not remove it. */
const expectRobotStays = async () => {
    if (!(await service(ROBOT))) {
        throw new Error('A failed cloud login removed the cached robot');
    }
};

const firstRun = async () => {
    await resetMock(1);
    await resetCloud();
    // Make sure the robot is in HomeKit and cached before the cloud misbehaves.
    await useDefaultRobot();
    await waitConnected(1, ROBOT);
};

scenario('Cloud login works: the robot and its password come from the cloud, and it can be used', async () => {
    await resetMock(1);
    await resetCloud();
    await useCloud();
    await waitFor('the log says the login succeeded and the robot is configured', () => logSince(120).includes('Configuring roomba: Mock Roomba'), 90000);
    await stillWorks();
    expectNoSecretsInLog();
    expectNoCrash(120);
});

scenario('Wrong account password: reported with a clear message, cached robot stays, recovers when fixed', async () => {
    await firstRun();
    await useCloud({ password: 'not-my-password' });
    await waitFor('the log says the login failed and why', () => {
        const log = logSince(120);

        return log.includes('Failed to login to iRobot') && log.includes('Authentication error');
    }, 90000);
    await expectRobotStays();
    expectNoSecretsInLog();
    await useCloud();
    await stillWorks();
});

scenario('The account is locked after too many tries: reported, cached robot stays', async () => {
    await firstRun();
    await mock(1, '/cloud', { modes: { gigya: 'locked' } });
    await useCloud();
    await waitFor('the log says the login failed', () => logSince(120).includes('Failed to login to iRobot'), 90000);
    await expectRobotStays();
    await resetCloud();
    await useCloud();
    await stillWorks();
});

scenario('Gigya is down or answers nonsense: reported, no crash, cached robot stays, recovers', async () => {
    await firstRun();
    for (const mode of ['down', 'garbage', 'missing-fields']) {
        await mock(1, '/cloud', { modes: { gigya: mode } });
        await useCloud();
        await waitFor(`the log says the login failed (Gigya ${mode})`, () => logSince(90).includes('Failed to login to iRobot'), 90000);
        await expectRobotStays();
        expectNoCrash(90);
    }
    await resetCloud();
    await useCloud();
    await stillWorks();
});

scenario('The first iRobot server is down: the second one is used and the login works', async () => {
    await resetMock(1);
    await resetCloud();
    await mock(1, '/cloud', { modes: { irobot1: 'down' } });
    await useCloud();
    await waitFor('the robot is configured through the second server', () => logSince(120).includes('Configuring roomba: Mock Roomba'), 90000);
    await stillWorks();

    const { requests } = await mock(1, '/cloud-status');

    if (!requests.some((r) => r.service === 'irobot2')) {
        throw new Error('The second iRobot server was never asked');
    }
});

scenario('Both iRobot servers fail: reported, cached robot stays, recovers', async () => {
    await firstRun();
    await mock(1, '/cloud', { modes: { irobot1: 'garbage', irobot2: 'down' } });
    await useCloud();
    await waitFor('the log says the login failed', () => logSince(120).includes('Failed to login to iRobot'), 90000);
    await expectRobotStays();
    expectNoSecretsInLog();
    await resetCloud();
    await useCloud();
    await stillWorks();
});

scenario('A slow cloud does not block Homebridge and the robot is still found', async () => {
    await resetMock(1);
    await resetCloud();
    await mock(1, '/cloud', { modes: { gigya: 'slow' } });
    await useCloud();
    await waitFor('the robot is configured after the slow login', () => logSince(120).includes('Configuring roomba: Mock Roomba'), 90000);
    await resetCloud();
    await stillWorks();
});

scenario('An account with no robots, or with a robot that is not on the network, does not hold anything back', async () => {
    await resetMock(1);
    await resetCloud();
    await mock(1, '/cloud', { modes: { irobot1: 'no-robots' } });
    await useCloud();
    await sleep(8000);
    expectNoCrash(60);

    // Two robots in the account: one is on the network, the other is not.
    await resetCloud();
    await mock(1, '/cloud', { robots: [{ blid: 'GHOSTBLID0001', name: 'Ghost Roomba', password: 'x' }, MY_ROBOT] });
    await useCloud();
    await waitFor('the log says the ghost robot did not answer', () => logSince(180).includes('Failed to connect roomba: Ghost Roomba'), 120000);
    if (await service('Ghost Roomba')) {
        throw new Error('A robot that is not on the network got a HomeKit accessory');
    }
    await stillWorks();
});

scenario('The login runs again at every start: a robot added to the account later shows up after a restart', async () => {
    await resetMock(1);
    await resetCloud();
    await mock(1, '/cloud', { robots: [] });
    await useCloud();
    await sleep(8000);
    if (await service(ROBOT) && !(await service(`${ROBOT} Battery`))) {
        throw new Error('Unexpected half-made robot');
    }
    await resetCloud();
    await useCloud();
    await stillWorks();
});

await runScenarios('e2e-cloud');
