// Mock iRobot cloud: the two web services the plugin logs in to (see src/discovery/cloudLogin.ts).
//
//   1. Gigya (accounts.us1.gigya.com, POST /accounts.login): checks e-mail and password, answers with a proof of identity.
//   2. iRobot (unauth1/unauth2.prod.iot.irobotapi.com, POST /v2/login): trades that proof for the robot list, which holds the
//      BLID and the local password of every robot.
//
// Shapes come from the public projects dorita980, roombapy and Home Assistant. A reply that is a guess is marked "guess".
// One server answers for all three host names: it tells them apart with the Host header.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const CLOUD_HOSTS = ['accounts.us1.gigya.com', 'unauth1.prod.iot.irobotapi.com', 'unauth2.prod.iot.irobotapi.com'];

/** The proof Gigya hands out, and the only one the iRobot service accepts. A real proof is a signed value. */
const PROOF = { UID: 'mock-uid-0001', UIDSignature: 'mock-signature', signatureTimestamp: '1700000000' };

/**
 * What a service can be told to do. `ok` is the normal answer; every other value is one way a real service fails.
 *
 * - `bad-credentials` (Gigya): HTTP 200 with `statusCode` 403 and `errorCode` 403042, which is how Gigya reports a wrong password.
 * - `locked` (Gigya): `errorCode` 403120, too many wrong passwords (guess for the exact code).
 * - `down`: HTTP 503. `garbage`: HTTP 200 with text that is not JSON. `slow`: no answer for 8 seconds.
 * - `missing-fields` (Gigya): a success without the proof. `no-robots` (iRobot): an account with no robots.
 */
export const CLOUD_MODES = ['ok', 'bad-credentials', 'locked', 'down', 'garbage', 'slow', 'missing-fields', 'no-robots'];

/** A throwaway certificate that is valid for the cloud host names, so a client can trust it with `NODE_EXTRA_CA_CERTS`. */
export function cloudCertificate() {
    const dir = mkdtempSync(join(tmpdir(), 'mock-cloud-'));
    const key = join(dir, 'key.pem');
    const cert = join(dir, 'cert.pem');
    const san = CLOUD_HOSTS.map((host) => `DNS:${host}`).join(',');

    execFileSync('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '30',
        '-subj', '/CN=mock-irobot-cloud', '-addext', `subjectAltName=${san}`,
    ], { stdio: 'ignore' });

    return { key: readFileSync(key), cert: readFileSync(cert) };
}

/**
 * Start the mock cloud.
 * @param {object} options
 * @param {string} [options.email] the account e-mail that is accepted
 * @param {string} [options.password] the account password that is accepted
 * @param {Array<{ blid: string, name: string, password: string }>} [options.robots] the robots of the account
 * @param {number} [options.port] port to listen on (0 picks a free one)
 * @param {boolean} [options.tls] serve HTTPS (default). Plain HTTP is for unit tests that can change the URL.
 */
export async function startMockCloud({ email = 'mock@example.com', password = 'mock-cloud-password', robots = [], port = 443, tls = true } = {}) {
    const state = {
        email,
        password,
        robots: [...robots],
        modes: { gigya: 'ok', irobot1: 'ok', irobot2: 'ok' },
        /** Every request seen, newest last: `{ service, path, mode }`. For tests. Never holds the password. */
        requests: [],
    };

    const handler = (request, response) => {
        const chunks = [];

        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => {
            handle(state, request, Buffer.concat(chunks).toString(), response).catch((error) => {
                console.error('cloud request failed:', error);
                response.writeHead(500).end();
            });
        });
    };
    const certificate = tls ? cloudCertificate() : null;
    const server = tls ? createHttpsServer(certificate, handler) : createHttpServer(handler);

    await new Promise((resolve) => server.listen(port, resolve));

    return {
        state,
        port: server.address().port,
        /** The certificate to trust, as PEM text. `null` without TLS. */
        certificate: certificate?.cert.toString() ?? null,
        /** Set how a service answers: `{ gigya, irobot1, irobot2 }`, each one of `CLOUD_MODES`. */
        setModes(modes) {
            for (const [service, mode] of Object.entries(modes)) {
                if (!(service in state.modes) || !CLOUD_MODES.includes(mode)) {
                    throw new Error(`Unknown service or mode: ${service}=${mode}. Services: ${Object.keys(state.modes).join(', ')}. Modes: ${CLOUD_MODES.join(', ')}.`);
                }
                state.modes[service] = mode;
            }
        },
        setRobots(list) {
            state.robots = [...list];
        },
        setAccount(newEmail, newPassword) {
            state.email = newEmail;
            state.password = newPassword;
        },
        reset() {
            state.modes = { gigya: 'ok', irobot1: 'ok', irobot2: 'ok' };
            state.requests = [];
        },
        close: () => new Promise((resolve) => {
            server.closeAllConnections?.();
            server.close(resolve);
        }),
    };
}

async function handle(state, request, body, response) {
    const host = (request.headers.host ?? '').split(':')[0];
    const service = host.startsWith('accounts.') ? 'gigya' : host.startsWith('unauth2') ? 'irobot2' : 'irobot1';
    const mode = state.modes[service];

    state.requests.push({ service, path: request.url, mode });

    const send = (status, payload) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };

    if (mode === 'slow') {
        await new Promise((resolve) => setTimeout(resolve, 8000));
    }
    if (mode === 'down') {
        return send(503, { error: 'Service Unavailable' });
    }
    if (mode === 'garbage') {
        return send(200, '<html>Welcome to nginx!</html>');
    }

    if (service === 'gigya' && request.method === 'POST' && request.url.startsWith('/accounts.login')) {
        return gigyaLogin(state, mode, new URLSearchParams(body), send);
    }
    if (service !== 'gigya' && request.method === 'POST' && request.url.startsWith('/v2/login')) {
        return irobotLogin(state, mode, body, send);
    }
    send(404, { error: 'unknown route' });
}

function gigyaLogin(state, mode, form, send) {
    if (mode === 'locked') {
        return send(200, { statusCode: 403, errorCode: 403120, errorMessage: 'Account Temporarily Locked Out', errorDetails: 'Too many failed login attempts', callId: 'mock' });
    }
    if (mode === 'bad-credentials' || form.get('loginID') !== state.email || form.get('password') !== state.password) {
        // Gigya answers a wrong password with HTTP 200 and the real status inside the JSON.
        return send(200, { statusCode: 403, errorCode: 403042, errorMessage: 'Invalid LoginID', errorDetails: 'invalid loginID or password', callId: 'mock' });
    }
    if (mode === 'missing-fields') {
        return send(200, { statusCode: 200, errorCode: 0, callId: 'mock' });
    }
    send(200, { statusCode: 200, errorCode: 0, ...PROOF, sessionInfo: { sessionToken: 'mock-session-token' }, callId: 'mock' });
}

function irobotLogin(state, mode, body, send) {
    let request;

    try {
        request = JSON.parse(body);
    } catch {
        return send(400, { error: 'bad json' });
    }
    // The proof must be the one Gigya handed out (guess: the real service checks the signature; a wrong one is an HTTP 401).
    if (request.gigya?.uid !== PROOF.UID || request.gigya?.signature !== PROOF.UIDSignature || request.gigya?.timestamp !== PROOF.signatureTimestamp) {
        return send(401, { error: 'invalid gigya signature' });
    }

    const robots = mode === 'no-robots' ? [] : state.robots;

    send(200, {
        robots: Object.fromEntries(robots.map((robot) => [robot.blid, { name: robot.name, password: robot.password, sku: 'mock', softwareVer: 'mock-1.0' }])),
        // The real answer holds more (tokens, MQTT settings for the cloud connection). The plugin does not read them.
        credentials: { mock: true },
    });
}
