import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { issuePat, verifyPat } from '@/lib/auth/pat';
import type { PersonalAccessTokenRepository } from '@/lib/repositories/personal-access-tokens';
import { createSupabasePersonalAccessTokenRepository } from '@/lib/repositories/supabase/personal-access-tokens';
import { parseUserId, type UserId } from '@/lib/auth/user-id';
import {
  createAdminClient,
  createTestUser,
  deleteTestUser,
} from '../../helpers/supabase-admin';

const TEST_JWT_SECRET = 'a-very-long-test-jwt-secret-of-at-least-32-chars';

describe('Personal Access Tokens', () => {
  let admin: ReturnType<typeof createAdminClient>;
  let tokenRepository: PersonalAccessTokenRepository;
  let userId: UserId;
  const originalEnv = { ...process.env };

  beforeAll(async () => {
    admin = createAdminClient();
    tokenRepository = createSupabasePersonalAccessTokenRepository(admin);
    const user = await createTestUser(admin);
    userId = parseUserId(user.id);
  });

  afterAll(async () => {
    if (userId) {
      await deleteTestUser(admin, userId);
    }
    process.env = { ...originalEnv };
  });

  beforeEach(async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    await admin.from('personal_access_tokens').delete().eq('user_id', userId);
  });

  it('issuePat returns a JWT and records the row', async () => {
    const issued = await issuePat({
      userId,
      name: 'test-token',
      expiresInDays: 30,
      tokenRepository,
    });
    expect(issued.token.split('.')).toHaveLength(3);
    expect(issued.id).toMatch(/^[0-9a-f-]{36}$/);

    const { data } = await admin
      .from('personal_access_tokens')
      .select('id, name')
      .eq('id', issued.id)
      .single();
    expect(data?.name).toBe('test-token');
  });

  it('verifyPat resolves to userId+tokenId for a freshly issued token', async () => {
    const issued = await issuePat({
      userId,
      name: 'verify-token',
      expiresInDays: 30,
      tokenRepository,
    });
    const verified = await verifyPat(`Bearer ${issued.token}`, tokenRepository);
    expect(verified.userId).toBe(userId);
    expect(verified.tokenId).toBe(issued.id);
  });

  it('verifyPat rejects a tampered signature', async () => {
    const issued = await issuePat({
      userId,
      name: 'tamper',
      expiresInDays: 30,
      tokenRepository,
    });
    const tampered = issued.token.slice(0, -4) + 'AAAA';
    await expect(verifyPat(`Bearer ${tampered}`, tokenRepository)).rejects.toThrow();
  });

  it('verifyPat fails after the token is deleted', async () => {
    const issued = await issuePat({
      userId,
      name: 'revoke-test',
      expiresInDays: 30,
      tokenRepository,
    });
    await tokenRepository.deleteToken(userId, issued.id);
    await expect(verifyPat(`Bearer ${issued.token}`, tokenRepository)).rejects.toThrow();
  });

  it('verifyPat rejects missing or malformed Authorization header', async () => {
    await expect(verifyPat('', tokenRepository)).rejects.toThrow();
    await expect(verifyPat('Basic abc', tokenRepository)).rejects.toThrow();
  });
});
