// Conversions from repository records to the JSON shapes that routes and
// server-rendered pages send to clients.
import type { ItemSummaryDto, TokenSummaryDto } from '@swish/shared';
import type { ItemSummary } from '@/lib/repositories/items';
import type { PersonalAccessToken } from '@/lib/repositories/personal-access-tokens';
import type { UserSettings } from '@/lib/repositories/user-settings';

/**
 * AI settings as GET /api/settings and the settings page expose them. The
 * encrypted key never leaves the server; only its presence does.
 */
export type AiSettingsDto = {
  aiProvider: string
  aiModel: string
  aiSummaryLanguage: string
  aiCustomPrompt: string | null
  hasApiKey: boolean
}

/** Converts stored settings into AiSettingsDto. */
export function toAiSettingsDto(settings: UserSettings): AiSettingsDto {
  return {
    aiProvider: settings.aiProvider,
    aiModel: settings.aiModel,
    aiSummaryLanguage: settings.aiSummaryLanguage,
    aiCustomPrompt: settings.aiCustomPrompt,
    hasApiKey: Boolean(settings.encryptedApiKey),
  };
}

/**
 * Converts a stored token into the JSON shape that the API and the settings
 * page share. Timestamps become ISO 8601 strings, which the CLI and the
 * extension parse.
 */
export function toTokenSummaryDto(token: PersonalAccessToken): TokenSummaryDto {
  return {
    id: token.id,
    name: token.name,
    createdAt: token.createdAt.toISOString(),
    expiresAt: token.expiresAt?.toISOString() ?? null,
    lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
  };
}

/**
 * Converts a stored item into the JSON shape of GET /api/items. The creation
 * time becomes an ISO 8601 string, which the CLI parses.
 */
export function toItemSummaryDto(item: ItemSummary): ItemSummaryDto {
  return {
    id: item.id,
    url: item.url,
    title: item.title,
    summaryShort: item.summaryShort,
    summaryLong: item.summaryLong,
    processStatus: item.processStatus,
    errorMessage: item.errorMessage,
    isRead: item.isRead,
    sourceType: item.sourceType,
    createdAt: item.createdAt.toISOString(),
  };
}
