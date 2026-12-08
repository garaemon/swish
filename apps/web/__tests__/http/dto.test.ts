import { describe, expect, it } from 'vitest';
import { parseUserId } from '@/lib/auth/user-id';
import { toAiSettingsDto, toItemSummaryDto } from '@/lib/http/dto';
import type { ItemSummary } from '@/lib/repositories/items';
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

describe('toItemSummaryDto', () => {
  const storedItem: ItemSummary = {
    id: 'item-1',
    userId: parseUserId('user-1'),
    url: 'https://example.com/a',
    title: 'Example',
    summaryShort: 'Short.',
    summaryLong: 'Long.',
    processStatus: 'failed',
    errorMessage: 'scrape failed',
    sourceType: 'bookmark',
    isRead: true,
    createdAt: new Date('2026-12-07T01:02:03.456Z'),
  };

  it('should_convert_a_stored_item_into_the_dto', () => {
    const dto = toItemSummaryDto(storedItem);

    expect(dto).toEqual({
      id: 'item-1',
      url: 'https://example.com/a',
      title: 'Example',
      summaryShort: 'Short.',
      summaryLong: 'Long.',
      processStatus: 'failed',
      errorMessage: 'scrape failed',
      isRead: true,
      sourceType: 'bookmark',
      createdAt: '2026-12-07T01:02:03.456Z',
    });
  });
});
