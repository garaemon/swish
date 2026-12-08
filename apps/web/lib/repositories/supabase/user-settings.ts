import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PROVIDER,
  DEFAULT_AI_SUMMARY_LANGUAGE,
} from '@swish/shared/defaults';
import type { UserId } from '@/lib/auth/user-id';
import type { Database } from '@/lib/supabase/types';
import type {
  UserSettings,
  UserSettingsRepository,
  UserSettingsUpdate,
} from '../user-settings';

type SettingsColumns = Database['public']['Tables']['user_settings']['Update']

// Only the fields present in the update become columns, because PostgREST's
// upsert overwrites every column it receives, including ones set to null.
function toSettingsColumns(update: UserSettingsUpdate): SettingsColumns {
  return {
    ...(update.aiProvider !== undefined && { ai_provider: update.aiProvider }),
    ...(update.aiModel !== undefined && { ai_model: update.aiModel }),
    ...(update.aiSummaryLanguage !== undefined && {
      ai_summary_language: update.aiSummaryLanguage,
    }),
    ...(update.aiCustomPrompt !== undefined && { ai_custom_prompt: update.aiCustomPrompt }),
    ...(update.encryptedApiKey !== undefined && { encrypted_api_key: update.encryptedApiKey }),
  };
}

/**
 * Returns a UserSettingsRepository backed by the given client. Every query
 * filters by user_id, so the repository is safe to use with the
 * service-role client, which bypasses RLS.
 */
export function createSupabaseUserSettingsRepository(
  supabase: SupabaseClient<Database>,
): UserSettingsRepository {
  return {
    async loadSettings(userId: UserId): Promise<UserSettings> {
      const { data, error } = await supabase
        .from('user_settings')
        .select('ai_provider, ai_model, ai_summary_language, ai_custom_prompt, encrypted_api_key')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) {
        throw error;
      }
      return {
        aiProvider: data?.ai_provider ?? DEFAULT_AI_PROVIDER,
        aiModel: data?.ai_model ?? DEFAULT_AI_MODEL,
        aiSummaryLanguage: data?.ai_summary_language ?? DEFAULT_AI_SUMMARY_LANGUAGE,
        aiCustomPrompt: data?.ai_custom_prompt ?? null,
        encryptedApiKey: data?.encrypted_api_key ?? null,
      };
    },

    async saveSettings(userId: UserId, update: UserSettingsUpdate): Promise<void> {
      const { error } = await supabase
        .from('user_settings')
        .upsert({ ...toSettingsColumns(update), user_id: userId }, { onConflict: 'user_id' });
      if (error) {
        throw error;
      }
    },
  };
}
