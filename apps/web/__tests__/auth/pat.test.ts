import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerEnv } from '@/lib/env';

vi.mock('@/lib/env', () => ({
  getServerEnv: (): Partial<ServerEnv> => ({
    JWT_SECRET: 'a-very-long-test-jwt-secret-of-at-least-32-chars',
  }),
}));

import { issuePat, verifyPat } from '@/lib/auth/pat';
import { parseUserId } from '@/lib/auth/user-id';
import type {
  PersonalAccessToken,
  PersonalAccessTokenRepository,
} from '@/lib/repositories/personal-access-tokens';

const OWNER_ID = parseUserId('owner');

type InMemoryTokenRepository = PersonalAccessTokenRepository & {
  readonly storedTokens: Map<string, PersonalAccessToken>
}

function createInMemoryTokenRepository(): InMemoryTokenRepository {
  const storedTokens = new Map<string, PersonalAccessToken>();
  return {
    storedTokens,
    async insertToken(token) {
      const id = crypto.randomUUID();
      storedTokens.set(id, { ...token, id, createdAt: new Date(), lastUsedAt: null });
      return id;
    },
    async findToken(userId, tokenId) {
      const token = storedTokens.get(tokenId);
      return token?.userId === userId ? token : null;
    },
    async listTokens(userId) {
      return [...storedTokens.values()].filter((token) => token.userId === userId);
    },
    async recordTokenUse() {},
    async deleteToken(userId, tokenId) {
      return storedTokens.get(tokenId)?.userId === userId && storedTokens.delete(tokenId)
        ? 'deleted'
        : 'not_found';
    },
  };
}

async function issueOwnerToken(tokenRepository: PersonalAccessTokenRepository): Promise<string> {
  const issued = await issuePat({
    userId: OWNER_ID,
    name: 'cli',
    expiresInDays: 1,
    tokenRepository,
  });
  return issued.token;
}

describe('verifyPat', () => {
  let tokenRepository: InMemoryTokenRepository;

  beforeEach(() => {
    tokenRepository = createInMemoryTokenRepository();
  });

  it('should_verify_a_token_even_when_recording_its_use_fails', async () => {
    const jwt = await issueOwnerToken(tokenRepository);
    const failingRepository: PersonalAccessTokenRepository = {
      ...tokenRepository,
      recordTokenUse: () => Promise.reject(new Error('database unavailable')),
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const verified = await verifyPat(`Bearer ${jwt}`, failingRepository);

    expect(verified.userId).toBe(OWNER_ID);
  });

  it('should_reject_a_token_whose_stored_expiry_has_passed', async () => {
    const jwt = await issueOwnerToken(tokenRepository);
    for (const [id, token] of tokenRepository.storedTokens) {
      tokenRepository.storedTokens.set(id, { ...token, expiresAt: new Date(Date.now() - 1000) });
    }

    const verification = verifyPat(`Bearer ${jwt}`, tokenRepository);

    await expect(verification).rejects.toThrow('PAT is expired');
  });

  it('should_reject_a_token_whose_row_is_gone', async () => {
    const jwt = await issueOwnerToken(tokenRepository);
    tokenRepository.storedTokens.clear();

    const verification = verifyPat(`Bearer ${jwt}`, tokenRepository);

    await expect(verification).rejects.toThrow('PAT has been revoked');
  });
});
