// Behavior that every PersonalAccessTokenRepository implementation must
// share. Each backend's test file calls this with its own fixture, so the
// Supabase and the D1 implementations are held to the same rules.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PersonalAccessTokenRepository } from '@/lib/repositories/personal-access-tokens';
import type { UserId } from '@/lib/auth/user-id';

/** A repository plus two users that exist in its backing store. */
export type PersonalAccessTokenFixture = {
  readonly repository: PersonalAccessTokenRepository
  readonly ownerId: UserId
  readonly otherUserId: UserId
  readonly dispose: () => Promise<void>
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

// A token id that no backend can have issued. It is not a UUID, so it also
// checks that a malformed id is reported as missing instead of throwing.
const UNKNOWN_TOKEN_ID = 'unknown-token';

// Some backends store creation time in milliseconds. Waiting for the clock to
// move gives two inserts distinct timestamps, so the order is defined.
async function waitForNextMillisecond(): Promise<void> {
  const start = Date.now();
  while (Date.now() <= start) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/** Registers the shared PersonalAccessTokenRepository tests. */
export function describePersonalAccessTokenRepository(
  backendName: string,
  createFixture: () => Promise<PersonalAccessTokenFixture>,
): void {
  describe(`PersonalAccessTokenRepository (${backendName})`, () => {
    let fixture: PersonalAccessTokenFixture;

    beforeEach(async () => {
      fixture = await createFixture();
    });

    afterEach(async () => {
      await fixture.dispose();
    });

    async function insertOwnerToken(name: string): Promise<string> {
      return fixture.repository.insertToken({
        userId: fixture.ownerId,
        name,
        expiresAt: new Date(Date.now() + ONE_DAY_MS),
      });
    }

    it('should_find_an_inserted_token_by_owner_and_id', async () => {
      const tokenId = await insertOwnerToken('cli');

      const token = await fixture.repository.findToken(fixture.ownerId, tokenId);

      expect(token?.name).toBe('cli');
    });

    it('should_keep_the_expiry_to_the_millisecond', async () => {
      const expiresAt = new Date(Date.now() + ONE_DAY_MS);
      const tokenId = await fixture.repository.insertToken({
        userId: fixture.ownerId,
        name: 'cli',
        expiresAt,
      });

      const token = await fixture.repository.findToken(fixture.ownerId, tokenId);

      expect(token?.expiresAt?.getTime()).toBe(expiresAt.getTime());
    });

    it('should_not_find_a_token_for_another_user', async () => {
      const tokenId = await insertOwnerToken('cli');

      const token = await fixture.repository.findToken(fixture.otherUserId, tokenId);

      expect(token).toBeNull();
    });

    it('should_list_tokens_newest_first', async () => {
      await insertOwnerToken('first');
      await waitForNextMillisecond();
      await insertOwnerToken('second');

      const tokens = await fixture.repository.listTokens(fixture.ownerId);

      expect(tokens.map((token) => token.name)).toEqual(['second', 'first']);
    });

    it('should_not_list_another_users_tokens', async () => {
      await insertOwnerToken('cli');

      const tokens = await fixture.repository.listTokens(fixture.otherUserId);

      expect(tokens).toEqual([]);
    });

    it('should_record_the_last_use_time', async () => {
      const tokenId = await insertOwnerToken('cli');
      const usedAt = new Date();

      await fixture.repository.recordTokenUse(fixture.ownerId, tokenId, usedAt);

      const token = await fixture.repository.findToken(fixture.ownerId, tokenId);
      expect(token?.lastUsedAt?.getTime()).toBe(usedAt.getTime());
    });

    it('should_not_find_an_unknown_token_id', async () => {
      const token = await fixture.repository.findToken(fixture.ownerId, UNKNOWN_TOKEN_ID);

      expect(token).toBeNull();
    });

    it('should_not_record_a_use_for_another_users_token', async () => {
      const tokenId = await insertOwnerToken('cli');

      await fixture.repository.recordTokenUse(fixture.otherUserId, tokenId, new Date());

      const token = await fixture.repository.findToken(fixture.ownerId, tokenId);
      expect(token?.lastUsedAt).toBeNull();
    });

    it('should_ignore_a_use_of_an_unknown_token_id', async () => {
      const recording = fixture.repository.recordTokenUse(
        fixture.ownerId,
        UNKNOWN_TOKEN_ID,
        new Date(),
      );

      await expect(recording).resolves.toBeUndefined();
    });

    it('should_not_find_a_deleted_token', async () => {
      const tokenId = await insertOwnerToken('cli');

      await fixture.repository.deleteToken(fixture.ownerId, tokenId);

      const token = await fixture.repository.findToken(fixture.ownerId, tokenId);
      expect(token).toBeNull();
    });

    it('should_report_not_found_when_deleting_an_unknown_token_id', async () => {
      const outcome = await fixture.repository.deleteToken(fixture.ownerId, UNKNOWN_TOKEN_ID);

      expect(outcome).toBe('not_found');
    });

    it('should_report_deleted_when_the_owner_deletes_a_token', async () => {
      const tokenId = await insertOwnerToken('cli');

      const outcome = await fixture.repository.deleteToken(fixture.ownerId, tokenId);

      expect(outcome).toBe('deleted');
    });

    it('should_report_not_found_when_another_user_deletes_a_token', async () => {
      const tokenId = await insertOwnerToken('cli');

      const outcome = await fixture.repository.deleteToken(fixture.otherUserId, tokenId);

      expect(outcome).toBe('not_found');
    });

    it('should_keep_a_token_that_another_user_tried_to_delete', async () => {
      const tokenId = await insertOwnerToken('cli');

      await fixture.repository.deleteToken(fixture.otherUserId, tokenId);

      const token = await fixture.repository.findToken(fixture.ownerId, tokenId);
      expect(token).not.toBeNull();
    });
  });
}
