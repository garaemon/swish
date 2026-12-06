import { describe, expect, it } from 'vitest';
import { toAiSettingsDto } from '@/lib/http/dto';
import type { UserSettings } from '@/lib/repositories/user-settings';

const storedSettings: UserSettings = {
  aiProvider: 'gemini',
  aiModel: 'gemini-2.5-pro',
  aiSummaryLanguage: 'en',
  aiCustomPrompt: 'Be brief.',
  encryptedApiKey: 'v1:iv:tag:ciphertext',
};

describe('toAiSettingsDto', () => {
  it('should_not_expose_the_encrypted_api_key', () => {
    const dto = toAiSettingsDto(storedSettings);

    expect(JSON.stringify(dto)).not.toContain(storedSettings.encryptedApiKey);
  });

  it('should_report_a_missing_key_as_absent', () => {
    const dto = toAiSettingsDto({ ...storedSettings, encryptedApiKey: null });

    expect(dto.hasApiKey).toBe(false);
  });

  it('should_convert_stored_settings_into_the_dto', () => {
    const dto = toAiSettingsDto(storedSettings);

    expect(dto).toEqual({
      aiProvider: 'gemini',
      aiModel: 'gemini-2.5-pro',
      aiSummaryLanguage: 'en',
      aiCustomPrompt: 'Be brief.',
      hasApiKey: true,
    });
  });
});
