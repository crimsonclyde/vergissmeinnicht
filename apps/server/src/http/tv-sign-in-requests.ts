import { randomBytes, randomInt, createHash } from 'node:crypto';
import type { UserId } from '@vergissmeinnicht/domain';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const TV_USER_CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/u;
export const TV_DEVICE_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
const TTL_MS = 5 * 60_000;
const POLL_INTERVAL_MS = 5_000;
const MAX_PENDING = 256;

type Approval = { userId: UserId; sessionId: string };
type TvRequest = { userCodeHash: string; expiresAt: number; nextPollAt: number; approval?: Approval };

function digest(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function userCode() {
  const raw = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** Ephemeral to the server process. Only digests and approval IDs are kept; a restart expires requests. */
export function createTvSignInRequests(now: () => number = () => Date.now()) {
  const requests = new Map<string, TvRequest>();

  return {
    start() {
      const time = now();
      for (const [hash, request] of requests) if (request.expiresAt <= time) requests.delete(hash);
      if (requests.size >= MAX_PENDING) return null;

      let code: string;
      let userCodeHash: string;
      do {
        code = userCode();
        userCodeHash = digest(code);
      } while ([...requests.values()].some(request => request.userCodeHash === userCodeHash));

      const deviceCode = randomBytes(32).toString('base64url');
      requests.set(digest(deviceCode), { userCodeHash, expiresAt: time + TTL_MS, nextPollAt: time + POLL_INTERVAL_MS });
      return { userCode: code, deviceCode, expiresInSeconds: TTL_MS / 1000, pollIntervalSeconds: POLL_INTERVAL_MS / 1000 };
    },
    approve(code: string, approval: Approval): boolean {
      const hash = digest(code);
      const request = [...requests.values()].find(candidate => candidate.userCodeHash === hash);
      if (request === undefined || request.expiresAt <= now() || request.approval !== undefined) return false;
      request.approval = approval;
      return true;
    },
    claim(deviceCode: string) {
      const hash = digest(deviceCode);
      const request = requests.get(hash);
      const time = now();
      if (request === undefined || request.expiresAt <= time) {
        requests.delete(hash);
        return { status: 'invalid' } as const;
      }
      if (request.nextPollAt > time) {
        return { status: 'slow_down', retryAfterSeconds: Math.ceil((request.nextPollAt - time) / 1000) } as const;
      }
      if (request.approval === undefined) {
        request.nextPollAt = time + POLL_INTERVAL_MS;
        return { status: 'pending' } as const;
      }
      // Consume synchronously before any session I/O, so concurrent redemptions cannot both succeed.
      requests.delete(hash);
      return { status: 'approved', approval: request.approval, expiresAt: request.expiresAt } as const;
    },
  };
}
