import { describe, expect, it, vi } from 'vitest';
import { CloudLoginError, loginToIRobotCloud } from '../../src/discovery/cloudLogin';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const gigyaOk = { statusCode: 200, errorCode: 0, UID: 'u', UIDSignature: 's', signatureTimestamp: '1', sessionInfo: { sessionToken: 't' } };
const robots = { robots: { abc: { name: 'Roomba', password: 'robot-pw' } } };

/** A fetch that answers per URL prefix, in order. */
function fakeFetch(...answers: Array<() => Response | Promise<Response>>) {
    const fn = vi.fn();

    answers.forEach(answer => fn.mockImplementationOnce(answer));

    return fn as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe('loginToIRobotCloud', () => {
    it('returns the robots with their passwords', async () => {
        const fetchFn = fakeFetch(() => json(gigyaOk), () => json(robots));

        expect(await loginToIRobotCloud('me@example.com', 'cloud-pw', { fetchFn })).toEqual([{ name: 'Roomba', blid: 'abc', password: 'robot-pw' }]);
    });

    it('sends the password in the body of the request, not in the URL', async () => {
        const fetchFn = fakeFetch(() => json(gigyaOk), () => json(robots));

        await loginToIRobotCloud('me@example.com', 'cloud-pw', { fetchFn });

        const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];

        expect(url).not.toContain('cloud-pw');
        expect(url).not.toContain('example.com');
        expect(String(init.body)).toContain('password=cloud-pw');
        expect(init.method).toBe('POST');
    });

    it('tries the second iRobot server when the first fails', async () => {
        const fetchFn = fakeFetch(() => json(gigyaOk), () => json({}, 500), () => json(robots));

        expect(await loginToIRobotCloud('a', 'b', { fetchFn })).toHaveLength(1);
        expect(String(fetchFn.mock.calls[2][0])).toContain('unauth2');
    });

    it.each([
        ['an HTTP 403', () => json({}, 403)],
        ['a Gigya error 403', () => json({ statusCode: 403, errorCode: 403042, errorMessage: 'Invalid LoginID' })],
    ])('reports wrong credentials (%s) without the password', async (_name, answer) => {
        const fetchFn = fakeFetch(answer);
        const error = await loginToIRobotCloud('me@example.com', 'cloud-pw', { fetchFn }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CloudLoginError);
        expect((error as Error).message).toContain('Authentication error');
        expect((error as Error).message).not.toContain('cloud-pw');
    });

    it('fails with a readable message when the iRobot answer has no robots', async () => {
        const fetchFn = fakeFetch(() => json(gigyaOk), () => json({}), () => json({}));

        await expect(loginToIRobotCloud('a', 'b', { fetchFn })).rejects.toThrow(/no robots/);
    });

    it('turns a network error into a CloudLoginError', async () => {
        const fetchFn = fakeFetch(() => Promise.reject(new Error('getaddrinfo ENOTFOUND')));

        await expect(loginToIRobotCloud('a', 'b', { fetchFn })).rejects.toThrow(/ENOTFOUND/);
    });

    it('does not accept an answer that is not JSON', async () => {
        const fetchFn = fakeFetch(() => new Response('<html>', { status: 200 }));

        await expect(loginToIRobotCloud('a', 'b', { fetchFn })).rejects.toBeInstanceOf(CloudLoginError);
    });
});
