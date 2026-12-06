import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types';
import type {
  DeleteOutcome,
  NewPersonalAccessToken,
  PersonalAccessToken,
  PersonalAccessTokenRepository,
} from '../personal-access-tokens';
import { parseUserId, type UserId } from '@/lib/auth/user-id';

type TokenRow = Pick<
  Database['public']['Tables']['personal_access_tokens']['Row'],
  'id' | 'user_id' | 'name' | 'created_at' | 'expires_at' | 'last_used_at'
>

const TOKEN_COLUMNS = 'id, user_id, name, created_at, expires_at, last_used_at';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The id column is a Postgres uuid, which rejects other text with error
// 22P02. A malformed id cannot match any row, so callers treat it as missing.
function isStorableTokenId(tokenId: string): boolean {
  return UUID_PATTERN.test(tokenId);
}

function parseNullableTimestamp(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

function toPersonalAccessToken(row: TokenRow): PersonalAccessToken {
  if (row.created_at === null) {
    // The column has a now() default, so null means the schema changed.
    throw new Error(`personal_access_tokens ${row.id} has no created_at`);
  }
  return {
    id: row.id,
    userId: parseUserId(row.user_id),
    name: row.name,
    createdAt: new Date(row.created_at),
    expiresAt: parseNullableTimestamp(row.expires_at),
    lastUsedAt: parseNullableTimestamp(row.last_used_at),
  };
}

/**
 * Returns a PersonalAccessTokenRepository backed by the given client. Every
 * query filters by user_id, so the repository is safe to use with the
 * service-role client, which bypasses RLS.
 */
export function createSupabasePersonalAccessTokenRepository(
  supabase: SupabaseClient<Database>,
): PersonalAccessTokenRepository {
  return {
    async insertToken(token: NewPersonalAccessToken): Promise<string> {
      const { data, error } = await supabase
        .from('personal_access_tokens')
        .insert({
          user_id: token.userId,
          name: token.name,
          expires_at: token.expiresAt.toISOString(),
        })
        .select('id')
        .single();
      if (error) {
        throw error;
      }
      return data.id;
    },

    async findToken(userId: UserId, tokenId: string): Promise<PersonalAccessToken | null> {
      if (!isStorableTokenId(tokenId)) {
        return null;
      }
      const { data, error } = await supabase
        .from('personal_access_tokens')
        .select(TOKEN_COLUMNS)
        .eq('id', tokenId)
        .eq('user_id', userId)
        .maybeSingle();
      if (error) {
        throw error;
      }
      return data === null ? null : toPersonalAccessToken(data);
    },

    async listTokens(userId: UserId): Promise<readonly PersonalAccessToken[]> {
      const { data, error } = await supabase
        .from('personal_access_tokens')
        .select(TOKEN_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (error) {
        throw error;
      }
      return data.map(toPersonalAccessToken);
    },

    async recordTokenUse(userId: UserId, tokenId: string, usedAt: Date): Promise<void> {
      if (!isStorableTokenId(tokenId)) {
        return;
      }
      const { error } = await supabase
        .from('personal_access_tokens')
        .update({ last_used_at: usedAt.toISOString() })
        .eq('id', tokenId)
        .eq('user_id', userId);
      if (error) {
        throw error;
      }
    },

    async deleteToken(userId: UserId, tokenId: string): Promise<DeleteOutcome> {
      if (!isStorableTokenId(tokenId)) {
        return 'not_found';
      }
      const { data, error } = await supabase
        .from('personal_access_tokens')
        .delete()
        .eq('id', tokenId)
        .eq('user_id', userId)
        .select('id');
      if (error) {
        throw error;
      }
      return data.length > 0 ? 'deleted' : 'not_found';
    },
  };
}
