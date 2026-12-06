import { createSupabasePersonalAccessTokenRepository } from '@/lib/repositories/supabase/personal-access-tokens';
import { parseUserId } from '@/lib/auth/user-id';
import { createAdminClient, createTestUser, deleteTestUser } from '../../helpers/supabase-admin';
import { describePersonalAccessTokenRepository } from '../../repositories/personal-access-tokens.contract';

describePersonalAccessTokenRepository('Supabase', async () => {
  const admin = createAdminClient();
  const [owner, otherUser] = await Promise.all([createTestUser(admin), createTestUser(admin)]);
  return {
    repository: createSupabasePersonalAccessTokenRepository(admin),
    ownerId: parseUserId(owner.id),
    otherUserId: parseUserId(otherUser.id),
    dispose: async () => {
      await Promise.all([deleteTestUser(admin, owner.id), deleteTestUser(admin, otherUser.id)]);
    },
  };
});
