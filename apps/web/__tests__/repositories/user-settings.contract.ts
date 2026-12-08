// Behavior that every UserSettingsRepository implementation must share.
// Each backend's test file calls this with its own fixture.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PROVIDER,
  DEFAULT_AI_SUMMARY_LANGUAGE,
} from '@swish/shared/defaults';
import type { UserId } from '@/lib/auth/user-id';
import type { UserSettingsRepository } from '@/lib/repositories/user-settings';

/**
 * A repository plus two users that exist in its backing store. Neither user
 * has a settings record yet, so the tests also cover the first save.
 */
export type UserSettingsFixture = {
  readonly repository: UserSettingsRepository
  readonly ownerId: UserId
  readonly otherUserId: UserId
  readonly dispose: () => Promise<void>
}

/** Registers the shared UserSettingsRepository tests. */
export function describeUserSettingsRepository(
  backendName: string,
  createFixture: () => Promise<UserSettingsFixture>,
): void {
  describe(`UserSettingsRepository (${backendName})`, () => {
    let fixture: UserSettingsFixture;

    beforeEach(async () => {
      fixture = await createFixture();
    });

    afterEach(async () => {
      await fixture.dispose();
    });

    it('should_return_the_defaults_when_nothing_was_saved', async () => {
      const settings = await fixture.repository.loadSettings(fixture.ownerId);

      expect(settings).toEqual({
        aiProvider: DEFAULT_AI_PROVIDER,
        aiModel: DEFAULT_AI_MODEL,
        aiSummaryLanguage: DEFAULT_AI_SUMMARY_LANGUAGE,
        aiCustomPrompt: null,
        encryptedApiKey: null,
      });
    });

    it('should_return_every_saved_field', async () => {
      // Every value differs from its default, so a field that is never stored
      // fails the comparison instead of passing on its default.
      const savedSettings = {
        aiProvider: 'test-provider',
        aiModel: 'gemini-2.5-pro',
        aiSummaryLanguage: 'Japanese',
        aiCustomPrompt: 'Be brief.',
        encryptedApiKey: 'v1:a:b:c',
      };
      await fixture.repository.saveSettings(fixture.ownerId, savedSettings);

      const settings = await fixture.repository.loadSettings(fixture.ownerId);

      expect(settings).toEqual(savedSettings);
    });

    it('should_keep_fields_that_a_later_save_omits', async () => {
      await fixture.repository.saveSettings(fixture.ownerId, { encryptedApiKey: 'v1:a:b:c' });

      await fixture.repository.saveSettings(fixture.ownerId, { aiModel: 'gemini-2.5-pro' });

      const settings = await fixture.repository.loadSettings(fixture.ownerId);
      expect(settings.encryptedApiKey).toBe('v1:a:b:c');
    });

    it('should_clear_the_custom_prompt_when_saved_as_null', async () => {
      await fixture.repository.saveSettings(fixture.ownerId, { aiCustomPrompt: 'Be brief.' });

      await fixture.repository.saveSettings(fixture.ownerId, { aiCustomPrompt: null });

      const settings = await fixture.repository.loadSettings(fixture.ownerId);
      expect(settings.aiCustomPrompt).toBeNull();
    });

    it('should_not_change_another_users_settings', async () => {
      await fixture.repository.saveSettings(fixture.ownerId, { aiModel: 'gemini-2.5-pro' });

      const settings = await fixture.repository.loadSettings(fixture.otherUserId);

      expect(settings.aiModel).toBe(DEFAULT_AI_MODEL);
    });
  });
}
