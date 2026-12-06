// Conversions from repository records to the JSON shapes in @swish/shared.
import type { TokenSummaryDto } from '@swish/shared';
import type { PersonalAccessToken } from '@/lib/repositories/personal-access-tokens';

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
