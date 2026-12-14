/**
 * Log in to the iRobot cloud and list the robots of the account with their passwords.
 *
 * This is the only contact with the cloud, and it happens once at every Homebridge start. Two services are involved:
 * Gigya (an identity service) checks the e-mail and password, then iRobot's own API trades the Gigya proof for the
 * robot list. The values below are the ones the iRobot Android app uses.
 *
 * Error messages never contain the password or a raw response: they are shown in the Homebridge log.
 */

const GIGYA_LOGIN_URL = 'https://accounts.us1.gigya.com/accounts.login';
const GIGYA_API_KEY = '3_rWtvxmUKwgOzu3AUPTMLnM46lj-LxURGflmu5PcE_sGptTbD-wMeshVbLvYpq01K';
const IROBOT_APP_ID = 'ANDROID-C7FB240E-DF34-42D7-AE4E-A8C17079A294';

/** iRobot runs two login servers. The second one is tried when the first fails. */
const IROBOT_SERVERS = [1, 2];

/** One robot of the account, as the cloud lists it. The address in the cloud answer is not used. */
export interface CloudRobot {
    name: string;
    blid: string;
    password: string;
}

export interface CloudLoginOptions {
    /** Maximum time for each request, in milliseconds. Default 30000. */
    timeoutMs?: number;
    /** The function that makes HTTP requests. Default: the global `fetch`. Replaced in tests. */
    fetchFn?: typeof fetch;
}

/** A login that failed for a reason the user can read in the log. */
export class CloudLoginError extends Error {}

/**
 * Log in and list the robots.
 *
 * @param email - The iRobot account e-mail
 * @param password - The iRobot account password
 * @param options - Mostly for tests
 *
 * @throws {CloudLoginError} When the login fails. The message is safe to log.
 */
export async function loginToIRobotCloud(email: string, password: string, options: CloudLoginOptions = {}): Promise<CloudRobot[]> {
    const { timeoutMs = 30_000, fetchFn = fetch } = options;
    const gigya = await loginToGigya(email, password, fetchFn, timeoutMs);

    return loginToIRobot(gigya, fetchFn, timeoutMs);
}

/** The proof of identity that Gigya gives after a good login. */
interface GigyaProof {
    UID: string;
    UIDSignature: string;
    signatureTimestamp: string;
}

interface GigyaAnswer extends Partial<GigyaProof> {
    statusCode?: number;
    errorCode?: number;
    errorMessage?: string;
    errorDetails?: string;
    sessionInfo?: { sessionToken?: string };
}

async function loginToGigya(email: string, password: string, fetchFn: typeof fetch, timeoutMs: number): Promise<GigyaProof> {
    // The password goes in the body of the request, not in the URL, so it is not kept in any request log.
    const body = new URLSearchParams({ apiKey: GIGYA_API_KEY, targetenv: 'mobile', loginID: email, password, format: 'json', targetEnv: 'mobile' });
    const response = await request(fetchFn, GIGYA_LOGIN_URL, { method: 'POST', body }, timeoutMs, 'Gigya API');

    if (response.status === 401 || response.status === 403) {
        throw new CloudLoginError(`Authentication error. Check your credentials. Gigya answered with status ${response.status}`);
    }
    if (response.status === 400) {
        throw new CloudLoginError('Gigya refused the login request with status 400.');
    }
    if (response.status !== 200) {
        throw new CloudLoginError(`Unexpected response from Gigya, status ${response.status}`);
    }

    const answer = await readJson<GigyaAnswer>(response, 'Gigya');

    if (answer.statusCode === 403) {
        throw new CloudLoginError(`Authentication error. Please check your credentials. ${describeGigyaError(answer)}`);
    }
    if (answer.statusCode === 400) {
        throw new CloudLoginError(`Error logging into Gigya API. ${describeGigyaError(answer)}`);
    }
    if (answer.statusCode === 200 && answer.errorCode === 0 && answer.UID && answer.UIDSignature && answer.signatureTimestamp && answer.sessionInfo?.sessionToken) {
        return { UID: answer.UID, UIDSignature: answer.UIDSignature, signatureTimestamp: answer.signatureTimestamp };
    }

    throw new CloudLoginError(`Error logging into iRobot account, the login response has missing fields. ${describeGigyaError(answer)}`);
}

/** Only the error numbers and texts of Gigya, never the whole answer. */
function describeGigyaError(answer: GigyaAnswer): string {
    return [answer.errorCode, answer.errorMessage, answer.errorDetails].filter(Boolean).join(' ') || 'no details';
}

async function loginToIRobot(proof: GigyaProof, fetchFn: typeof fetch, timeoutMs: number): Promise<CloudRobot[]> {
    const body = JSON.stringify({
        app_id: IROBOT_APP_ID,
        assume_robot_ownership: 0,
        gigya: { signature: proof.UIDSignature, timestamp: proof.signatureTimestamp, uid: proof.UID },
    });
    let lastError: unknown;

    for (const server of IROBOT_SERVERS) {
        try {
            const response = await request(fetchFn, `https://unauth${server}.prod.iot.irobotapi.com/v2/login`,
                { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }, timeoutMs, 'iRobot account');
            const answer = await readJson<{ robots?: Record<string, { name: string, password: string }> }>(response, 'iRobot');

            if (!answer.robots) {
                throw new CloudLoginError(`Fatal error logging into iRobot account: no robots in the answer, status ${response.status}`);
            }

            return Object.entries(answer.robots).map(([blid, robot]) => ({ name: robot.name, blid, password: robot.password }));
        } catch (error) {
            lastError = error;
        }
    }

    throw lastError instanceof CloudLoginError ? lastError : new CloudLoginError(String(lastError));
}

/** Make a request with a time limit. A network problem becomes a `CloudLoginError` with a short text. */
async function request(fetchFn: typeof fetch, url: string, init: RequestInit, timeoutMs: number, service: string): Promise<Response> {
    try {
        return await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
        const reason = error instanceof Error ? (error.name === 'TimeoutError' ? 'timed out' : error.message) : 'unknown error';

        throw new CloudLoginError(`Fatal error logging into ${service}: ${reason}`);
    }
}

async function readJson<T>(response: Response, service: string): Promise<T> {
    try {
        return await response.json() as T;
    } catch {
        throw new CloudLoginError(`${service} answered with something that is not JSON, status ${response.status}`);
    }
}
