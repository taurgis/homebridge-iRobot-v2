// Mock iRobot Roomba: local MQTT-over-TLS broker (port 8883) plus UDP discovery (port 5678).
// It speaks the same protocol that dorita980 uses against a real robot.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createSocket } from 'node:dgram';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:tls';
import { Aedes } from 'aedes';

import { MockRobot } from './robot.mjs';

function selfSignedCert() {
    const dir = mkdtempSync(join(tmpdir(), 'mock-roomba-'));
    const key = join(dir, 'key.pem');
    const cert = join(dir, 'cert.pem');

    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '30', '-subj', '/CN=mock-roomba'], { stdio: 'ignore' });

    return { key: readFileSync(key), cert: readFileSync(cert) };
}

/**
 * Start a mock robot.
 * @param {object} options
 * @param {string} [options.blid] username the robot accepts
 * @param {string} [options.password] password the robot accepts
 * @param {number} [options.port] MQTT/TLS port (0 picks a free one)
 * @param {number} [options.discoveryPort] UDP discovery port, or null to disable
 * @param {number} [options.tickMs] real milliseconds per simulated minute (0 disables the clock)
 * @param {string} [options.model] robot model profile, see models.mjs (default i7)
 * @param {number} [options.missionMinutes] robot minutes until a mission finishes by itself (0 = never)
 * @param {MockRobot} [options.robot]
 */
export async function startMockRoomba({
    blid = 'MOCKBLID0001', password = 'mock-password', port = 8883, discoveryPort = 5678, tickMs = 1000, model = 'i7', missionMinutes = 0, robot,
} = {}) {
    robot ??= new MockRobot({ blid, model, missionMinutes });
    const aedes = await Aedes.createBroker();
    const topic = `$aws/things/${blid}/shadow/update`;
    // The real robot allows a single client at a time; so does the mock.
    let current = null;

    aedes.authenticate = (client, username, pass, done) => {
        const ok = username === blid && pass?.toString() === password;

        if (!ok) {
            const error = new Error('Bad credentials');

            error.returnCode = 4;
            return done(error, false);
        }
        done(null, true);
    };

    const publishState = () => aedes.publish({ topic, payload: JSON.stringify(robot.shadowUpdate()), qos: 0, retain: false }, () => {});

    aedes.on('clientReady', (client) => {
        current?.close();
        current = client;
        // The robot pushes its state to every connected client without a subscription.
        client.subscribe({ subscriptions: [{ topic, qos: 0 }] }, () => publishState());
    });

    aedes.on('publish', (packet, client) => {
        if (!client) {
            return;
        }
        try {
            const payload = JSON.parse(packet.payload.toString());

            if (packet.topic === 'cmd') {
                robot.command(payload);
            } else if (packet.topic === 'delta') {
                robot.delta(payload.state ?? {});
            } else {
                return;
            }
            publishState();
        } catch {
            // ignore malformed payloads, like the firmware does
        }
    });

    const server = createServer({
        ...selfSignedCert(),
        minVersion: 'TLSv1.2',
        ciphers: 'AES128-SHA256:TLS_AES_256_GCM_SHA384:@SECLEVEL=0',
    }, (socket) => aedes.handle(socket));

    await new Promise((resolve) => server.listen(port, resolve));

    let udp = null;

    if (discoveryPort !== null) {
        udp = createSocket({ type: 'udp4', reuseAddr: true });
        udp.on('message', (msg, rinfo) => {
            if (msg.toString() === 'irobotmcs') {
                const reply = {
                    ver: robot.profile.rooms ? '3' : '2',
                    hostname: `${robot.profile.rooms ? 'iRobot' : 'Roomba'}-${blid}`, robotname: robot.state.name, ip: process.env.MOCK_ROOMBA_IP ?? '127.0.0.1',
                    mac: '00:00:00:00:00:01', sw: 'mock-1.0', sku: robot.sku, nc: 0, proto: 'mqtt', cap: robot.state.cap,
                };

                udp.send(JSON.stringify(reply), rinfo.port, rinfo.address);
            }
        });
        await new Promise((resolve) => udp.bind(discoveryPort, resolve));
    }

    const clock = tickMs > 0 ? setInterval(() => {
        robot.tick(1);
        publishState();
    }, tickMs) : null;

    return {
        robot,
        port: server.address().port,
        publishState,
        async close() {
            clearInterval(clock);
            udp?.close();
            server.close();
            await new Promise((resolve) => aedes.close(resolve));
        },
    };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
    const mock = await startMockRoomba({
        blid: process.env.MOCK_ROOMBA_BLID ?? 'MOCKBLID0001',
        password: process.env.MOCK_ROOMBA_PASSWORD ?? 'mock-password',
        tickMs: Number(process.env.MOCK_ROOMBA_TICK_MS ?? 1000),
        model: process.env.MOCK_ROOMBA_MODEL ?? 'i7',
        missionMinutes: Number(process.env.MOCK_ROOMBA_MISSION_MINUTES ?? 0),
    });

    console.log(`Mock Roomba ${mock.robot.blid} (${mock.robot.model}, ${mock.robot.sku}) listening on mqtts://0.0.0.0:${mock.port}`);
    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.on(signal, () => mock.close().then(() => process.exit(0)));
    }
}
