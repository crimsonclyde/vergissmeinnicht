import { SESSION_POLICY } from '@vergissmeinnicht/auth';
import { canAuthenticate } from '@vergissmeinnicht/domain';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { AppServices } from '../composition.ts';
import { InvalidRequestError } from './errors.ts';
import { authenticate, issueSession, recordLogin, requireUser, sessionUser } from './session.ts';
import { createTvSignInRequests, TV_DEVICE_CODE_PATTERN, TV_USER_CODE_PATTERN } from './tv-sign-in-requests.ts';

const minute = 60_000;
const startBody = z.strictObject({});
const approvalBody = z.strictObject({ userCode: z.string().length(9).regex(TV_USER_CODE_PATTERN) });
const claimBody = z.strictObject({ deviceCode: z.string().length(43).regex(TV_DEVICE_CODE_PATTERN) });

function invalidCode(reply: FastifyReply) {
  return reply.code(404).send({ error: 'tv_pairing_invalid' });
}

export async function tvSignInRoutes(app: FastifyInstance, { services }: { services: AppServices }) {
  const pairings = createTvSignInRequests();
  const perAccount = app.createRateLimit({
    persist: 'tv-pairing-account', max: 10, timeWindow: 5 * minute,
    keyGenerator: (request) => `tv-pairing:account:${request.principal?.user.id ?? 'anonymous'}`,
  });

  app.get('/status', async () => ({ available: true }));

  app.post('/start', { bodyLimit: 1024, config: { rateLimit: { persist: 'tv-pairing-start', max: 10, timeWindow: minute } } }, async (request, reply) => {
    if (!startBody.safeParse(request.body).success) throw new InvalidRequestError();
    const pairing = pairings.start();
    if (pairing === null) return reply.code(429).header('retry-after', '60').send({ error: 'rate_limited' });
    return reply.code(201).send(pairing);
  });

  app.post('/approve', {
    bodyLimit: 1024, preHandler: requireUser(services),
    config: { rateLimit: { persist: 'tv-pairing-approval', max: 20, timeWindow: minute } },
  }, async (request, reply) => {
    const principal = request.principal;
    if (principal === null) return reply.code(401).send({ error: 'unauthenticated' });
    const limit = await perAccount(request);
    if (!limit.isAllowed && limit.isExceeded) return reply.code(429).header('retry-after', limit.ttlInSeconds).send({ error: 'rate_limited' });
    const parsed = approvalBody.safeParse(request.body);
    if (!parsed.success) throw new InvalidRequestError();
    const approved = pairings.approve(parsed.data.userCode, { userId: principal.user.id, sessionId: principal.sessionId });
    if (!approved) return invalidCode(reply);
    return reply.code(204).send();
  });

  app.post('/claim', { bodyLimit: 1024, config: { rateLimit: { persist: 'tv-pairing-claim', max: 60, timeWindow: minute } } }, async (request, reply) => {
    const parsed = claimBody.safeParse(request.body);
    if (!parsed.success) throw new InvalidRequestError();
    const result = pairings.claim(parsed.data.deviceCode);
    if (result.status === 'invalid') return invalidCode(reply);
    if (result.status === 'pending') return reply.code(202).send({ status: 'pending' });
    if (result.status === 'slow_down') return reply.code(429).header('retry-after', result.retryAfterSeconds).send({ error: 'rate_limited' });

    const { userId, sessionId: approvingSession } = result.approval;
    const approvalIsLive = () => {
      const now = new Date();
      return result.expiresAt > now.getTime() && services.sessionAccess.isActive(
        userId, approvingSession, now, new Date(now.getTime() - SESSION_POLICY.absoluteSeconds * 1000),
      );
    };
    if (await authenticate(services, request, reply) !== undefined) return reply.code(409).send({ error: 'tv_already_signed_in' });
    const user = await services.users.findById(userId);
    if (user === undefined || !canAuthenticate(user)) return invalidCode(reply);
    const signedIn = await sessionUser(services, user);
    if (!approvalIsLive()) return invalidCode(reply);

    const sessionId = await issueSession(services, request, reply, user.id);
    // Logout, password change or account revocation may race issuance. Do not send a cookie in that case.
    if (!approvalIsLive()) {
      reply.removeHeader('set-cookie');
      services.sessionAccess.revoke(userId, sessionId);
      return invalidCode(reply);
    }
    try { recordLogin(services, user, sessionId, 'tv_pairing'); }
    catch (error) {
      reply.removeHeader('set-cookie');
      services.sessionAccess.revoke(userId, sessionId);
      throw error;
    }
    return { status: 'signed_in', user: signedIn };
  });
}
