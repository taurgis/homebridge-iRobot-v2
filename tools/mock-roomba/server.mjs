// Mock iRobot Roomba: local MQTT-over-TLS broker (port 8883) plus UDP discovery (port 5678).
// It speaks the same protocol that dorita980 uses against a real robot.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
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
 * @param {string} [options.name] robot name shown in the state and in discovery
 * @param {string} [options.password] password the robot accepts
 * @param {number} [options.port] MQTT/TLS port (0 picks a free one)
 * @param {number} [options.discoveryPort] UDP discovery port, or null to disable
 * @param {number} [options.tickMs] real milliseconds per simulated minute (0 disables the clock)
 * @param {string} [options.model] robot model profile, see models.mjs (default i7)
 * @param {number} [options.missionMinutes] robot minutes until a mission finishes by itself (0 = never)
 * @param {number} [options.controlPort] HTTP port of the control API (0 picks a free one), or null to disable it
 * @param {MockRobot} [options.robot]
 */
export async function startMockRoomba({
    blid = 'MOCKBLID0001', name = 'Mock Roomba', password = 'mock-password', port = 8883, discoveryPort = 5678, tickMs = 1000, model = 'i7',
    missionMinutes = 0, controlPort = null, robot,
} = {}) {
    robot ??= new MockRobot({ blid, name, model, missionMinutes });
    const aedes = await Aedes.createBroker();
    const topic = `$aws/things/${blid}/shadow/update`;
    // The real robot allows a single client at a time; so does the mock.
    let current = null;
    // While set, the robot refuses new connections (power cut, Wi-Fi gone, another app holding the single slot).
    let offlineUntil = 0;
    // While set, the robot looks connected but says nothing: Wi-Fi that dies without closing the TCP connection.
    let frozenUntil = 0;

    aedes.authenticate = (client, username, pass, done) => {
        if (Date.now() < offlineUntil) {
            // MQTT return code 3: server unavailable.
            return done(Object.assign(new Error('Robot is offline'), { returnCode: 3 }), false);
        }
        if (username !== blid || pass?.toString() !== password) {
            // MQTT return code 4: bad user name or password.
            return done(Object.assign(new Error('Bad credentials'), { returnCode: 4 }), false);
        }
        done(null, true);
    };

    const publishState = () => Date.now() < frozenUntil || aedes.publish({ topic, payload: JSON.stringify(robot.shadowUpdate()), qos: 0, retain: false }, () => {});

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

    const controls = {
        /** Close the current client, like a Wi-Fi hiccup. It may reconnect at once. */
        drop() {
            current?.close();
        },
        /** Close the current client and refuse new ones for `seconds`. */
        goOffline(seconds) {
            offlineUntil = Date.now() + seconds * 1000;
            current?.close();
        },
        /**
         * Go silent without closing the connection, as a robot does when its Wi-Fi dies: nothing is sent (no state, no ping
         * answers) and commands are lost. A client only finds out through its keep-alive timeout (2 minutes for the
         * plugin's MQTT client). New connections are refused for the same time. At the end the connection is closed.
         */
        freeze(seconds) {
            frozenUntil = offlineUntil = Date.now() + seconds * 1000;
            if (current) {
                // Swallow everything the broker writes to this client (state pushes, ping answers), and stop the broker's
                // own keep-alive check: a robot that lost its Wi-Fi does not close the connection either.
                current.conn.write = () => true;
                clearTimeout(current._keepaliveTimer);
            }
            setTimeout(() => current?.close(), seconds * 1000).unref();
        },
        /** Publish any text as a state message, for example broken JSON. */
        publishRaw(payload, rawTopic = topic) {
            aedes.publish({ topic: rawTopic, payload: Buffer.from(String(payload)), qos: 0, retain: false }, () => {});
        },
    };

    let http = null;

    if (controlPort !== null) {
        http = createHttpServer((request, response) => handleControl(request, response, { robot, controls, publishState }));
        await new Promise((resolve) => http.listen(controlPort, resolve));
    }

    return {
        robot,
        port: server.address().port,
        controlPort: http?.address().port,
        publishState,
        ...controls,
        async close() {
            http?.close();
            clearInterval(clock);
            udp?.close();
            server.close();
            await new Promise((resolve) => aedes.close(resolve));
        },
    };
}

/** Route table of the control API. Each handler gets the parsed JSON body and returns the JSON answer. */
function controlRoutes({ robot, controls }) {
    return {
        'GET /status': () => ({ model: robot.model, state: robot.state }),
        'POST /error': ({ code = 1, phase = 'stuck' }) => robot.setError(Number(code), { phase }),
        'POST /stuck': ({ code = 1 }) => robot.getStuck(Number(code)),
        'POST /clear-error': () => robot.clearError(),
        'POST /bin': ({ full = true }) => robot.setBinFull(!!full),
        'POST /battery': ({ pct }) => { robot.state.batPct = Math.max(0, Math.min(100, Number(pct))); },
        'POST /tank': ({ pct }) => { robot.state.tankLvl = Math.max(0, Math.min(100, Number(pct))); },
        'POST /command': (body) => ({ understood: robot.command(body) }),
        'POST /tick': ({ minutes = 1 }) => robot.tick(Number(minutes)),
        'POST /mission-minutes': ({ minutes = 0 }) => { robot.missionMinutes = Number(minutes); },
        'POST /bump-map': () => robot.bumpMap(),
        'POST /drop': () => controls.drop(),
        'POST /offline': ({ seconds = 10 }) => controls.goOffline(Number(seconds)),
        'POST /freeze': ({ seconds = 120 }) => controls.freeze(Number(seconds)),
        'POST /raw': ({ payload = '', topic }) => controls.publishRaw(payload, topic),
        'POST /raw-state': ({ state = {} }) => controls.publishRaw(JSON.stringify({ state: { reported: state } })),
    };
}

/** The control API: plain JSON over HTTP, so a test script or `curl` can poke the robot while Homebridge talks to it. */
function handleControl(request, response, parts) {
    const chunks = [];

    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
        const route = controlRoutes(parts)[`${request.method} ${request.url.split('?')[0]}`];
        const send = (status, body) => {
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(JSON.stringify(body ?? { ok: true }));
        };

        if (!route) {
            return send(404, { error: 'unknown route', routes: Object.keys(controlRoutes(parts)) });
        }
        try {
            const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString()) : {};
            const result = route(body);

            // The raw routes publish exactly what was asked: a real state message after them would overwrite it.
            if (request.method === 'POST' && !request.url.startsWith('/raw')) {
                parts.publishState();
            }
            send(200, result);
        } catch (error) {
            console.error('control request failed:', error);
            send(400, { error: 'Bad request: check the route, the JSON body and its values.' });
        }
    });
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
    const mock = await startMockRoomba({
        blid: process.env.MOCK_ROOMBA_BLID ?? 'MOCKBLID0001',
        name: process.env.MOCK_ROOMBA_NAME ?? 'Mock Roomba',
        password: process.env.MOCK_ROOMBA_PASSWORD ?? 'mock-password',
        tickMs: Number(process.env.MOCK_ROOMBA_TICK_MS ?? 1000),
        model: process.env.MOCK_ROOMBA_MODEL ?? 'i7',
        missionMinutes: Number(process.env.MOCK_ROOMBA_MISSION_MINUTES ?? 0),
        controlPort: process.env.MOCK_ROOMBA_CONTROL_PORT === undefined ? null : Number(process.env.MOCK_ROOMBA_CONTROL_PORT),
    });

    console.log(`Mock Roomba ${mock.robot.blid} (${mock.robot.model}, ${mock.robot.sku}) listening on mqtts://0.0.0.0:${mock.port}`);
    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.on(signal, () => mock.close().then(() => process.exit(0)));
    }
}
