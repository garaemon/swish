// Entry point for data access. Routes and pages get repositories here and
// never see the storage backend.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthedUser } from '@/lib/auth/guard';
import { getSupabaseForUser } from '@/lib/supabase/client-for-user';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseServiceClient } from '@/lib/supabase/service';
import type { Database } from '@/lib/supabase/types';
import type { ItemRepository } from './items';
import type { PersonalAccessTokenRepository } from './personal-access-tokens';
import { createSupabaseItemRepository } from './supabase/items';
import { createSupabasePersonalAccessTokenRepository } from './supabase/personal-access-tokens';
import { createSupabaseUserSettingsRepository } from './supabase/user-settings';
import type { UserSettingsRepository } from './user-settings';

/**
 * Every repository the app uses. Callers depend on this type only, so the
 * storage backend can change without touching routes or pages.
 */
export type Repositories = {
  readonly items: ItemRepository
  readonly personalAccessTokens: PersonalAccessTokenRepository
  readonly userSettings: UserSettingsRepository
}

function createSupabaseRepositories(supabase: SupabaseClient<Database>): Repositories {
  return {
    items: createSupabaseItemRepository(supabase),
    personalAccessTokens: createSupabasePersonalAccessTokenRepository(supabase),
    userSettings: createSupabaseUserSettingsRepository(supabase),
  };
}

/** Returns repositories for a route handler that authenticated `user`. */
export async function createRepositoriesForUser(user: AuthedUser): Promise<Repositories> {
  return createSupabaseRepositories(await getSupabaseForUser(user));
}

/** Returns repositories for a page or server action of the signed-in user. */
export async function createSessionRepositories(): Promise<Repositories> {
  return createSupabaseRepositories(await createSupabaseServerClient());
}

/**
 * Returns repositories that work without a user session, for background
 * work and for verifying a Personal Access Token before the user is known.
 */
export function createServiceRepositories(): Repositories {
  return createSupabaseRepositories(createSupabaseServiceClient());
}
