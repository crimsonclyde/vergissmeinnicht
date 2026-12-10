import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { TOTP } from 'otpauth';
import { PASSWORD, startTestApp, type InjectResponse } from './test-harness.ts';

const root = '/api/auth/tv-pairing';
const sessionCookie = '__Secure-vmn.session_token=';

function cookieFrom(response: InjectResponse, prefix: string): string {
  const found = [response.headers['set-cookie'] ?? []].flat().find(value => value.startsWith(prefix));
  if (found === undefined) throw new Error(`Missing ${prefix} cookie on HTTP ${response.statusCode}`);
  return found;
}

describe('TV code sign-in', () => {
  let t: Awaited<ReturnType<typeof startTestApp>>;
  const advance = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));

  beforeEach(async () => {
    t = await startTestApp({ captureLogs: true });
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await t.close();
  });

  async function begin() {
    const response = await t.post(`${root}/start`, {});
    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['set-cookie']).toBeUndefined();
    return response.json<{ userCode: string; deviceCode: string; expiresInSeconds: number; pollIntervalSeconds: number }>();
  }

  it('requires browser approval and a device secret and issues just one normal session', async () => {
    const { userCode, deviceCode, pollIntervalSeconds } = await begin();
    expect(deviceCode).toMatch(/^[a-zA-Z0-9_-]{43}$/u);
    expect((await t.post(`${root}/approve`, { userCode })).statusCode).toBe(401);
    expect((await t.post(`${root}/approve`, { userCode }, t.admin, 'https://other.invalid')).statusCode).toBe(403);
    expect((await t.post(`${root}/claim`, { deviceCode: userCode })).statusCode).toBe(400);
    expect((await t.post(`${root}/claim`, { deviceCode: randomBytes(32).toString('base64url') })).statusCode).toBe(404);
    const early = await t.post(`${root}/claim`, { deviceCode });
    expect(early.statusCode).toBe(429);
    expect(Number(early.headers['retry-after'])).toBe(pollIntervalSeconds);
    advance(pollIntervalSeconds * 1000);
    const pending = await t.post(`${root}/claim`, { deviceCode });
    expect(pending.statusCode).toBe(202);
    expect(pending.json()).toEqual({ status: 'pending' });
    expect(pending.headers['set-cookie']).toBeUndefined();

    const guest = await t.invite('viewer@example.org', 'Viewer');
    expect((await t.post(`${root}/approve`, { userCode }, guest)).statusCode).toBe(204);
    expect((await t.post(`${root}/approve`, { userCode }, t.admin)).statusCode).toBe(404);
    advance(pollIntervalSeconds * 1000);
    const results = await Promise.all([t.post(`${root}/claim`, { deviceCode }), t.post(`${root}/claim`, { deviceCode })]);
    expect(results.map(response => response.statusCode).sort()).toEqual([200, 404]);
    const successful = results.find(response => response.statusCode === 200);
    if (successful === undefined) throw new Error('TV sign-in did not issue a session');
    const user = (await t.get('/api/auth/session', guest)).json<{ user: object }>().user;
    expect(successful.json()).toEqual({ status: 'signed_in', user });
    const cookie = cookieFrom(successful, sessionCookie);
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; SameSite=Strict/i);
    expect(cookie).toMatch(/; Max-Age=/i);
    expect(cookie).not.toContain(guest);
    expect((await t.get('/api/auth/session', cookie.split(';')[0])).json()).toEqual({ user });
    expect(t.logs).not.toContain(deviceCode);
    expect(t.logs).not.toContain(userCode);
    expect(t.database.sqlite.prepare("SELECT metadata FROM security_events WHERE type = 'LOGIN_SUCCEEDED'").all())
      .toContainEqual({ metadata: expect.stringContaining('tv_pairing') });
  });

  it('cannot redeem a pairing after its approving browser has signed out', async () => {
    const { userCode, deviceCode, pollIntervalSeconds } = await begin();
    expect((await t.post(`${root}/approve`, { userCode }, t.admin)).statusCode).toBe(204);
    expect((await t.post('/api/auth/sign-out', {}, t.admin)).statusCode).toBe(204);
    advance(pollIntervalSeconds * 1000);
    const response = await t.post(`${root}/claim`, { deviceCode });
    expect(response.statusCode).toBe(404);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('does not accept an outstanding TOTP challenge as the approving browser session', async () => {
    const setup = await t.post('/api/account/mfa/totp/setup', { password: PASSWORD }, t.admin);
    expect(setup.statusCode).toBe(200);
    const { secret } = setup.json<{ secret: string }>();
    const code = TOTP.generate({ secret: new TOTP({ secret }).secret, timestamp: Date.now() });
    const confirm = await t.post('/api/account/mfa/totp/confirm', { code }, t.admin);
    expect(confirm.statusCode).toBe(200);
    const completed = cookieFrom(confirm, sessionCookie);
    const passwordStep = await t.post('/api/auth/sign-in', { email: 'admin@example.org', password: PASSWORD });
    expect(passwordStep.json()).toEqual({ mfaRequired: true });
    const challenge = cookieFrom(passwordStep, '__Secure-vmn.mfa_challenge=');
    const { userCode } = await begin();
    expect((await t.post(`${root}/approve`, { userCode }, challenge.split(';')[0])).statusCode).toBe(401);
    expect((await t.post(`${root}/approve`, { userCode }, completed.split(';')[0])).statusCode).toBe(204);
  });

  it('rejects expired requests and drops existing requests on server restart', async () => {
    const expired = await begin();
    advance(expired.expiresInSeconds * 1000);
    expect((await t.post(`${root}/approve`, { userCode: expired.userCode }, t.admin)).statusCode).toBe(404);
    expect((await t.post(`${root}/claim`, { deviceCode: expired.deviceCode })).statusCode).toBe(404);
    const active = await begin();
    await t.restart();
    expect((await t.post(`${root}/approve`, { userCode: active.userCode }, t.admin)).statusCode).toBe(404);
  });
});
