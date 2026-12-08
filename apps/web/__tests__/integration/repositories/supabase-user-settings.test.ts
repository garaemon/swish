import { parseUserId } from '@/lib/auth/user-id';
import { createSupabaseUserSettingsRepository } from '@/lib/repositories/supabase/user-settings';
import { createAdminClient, createTestUser, deleteTestUser } from '../../helpers/supabase-admin';
import { describeUserSettingsRepository } from '../../repositories/user-settings.contract';

describeUserSettingsRepository('Supabase', async () => {
  const admin = createAdminClient();
  const [owner, otherUser] = await Promise.all([createTestUser(admin), createTestUser(admin)]);
  const deleteUsers = async (): Promise<void> => {
    await Promise.all([deleteTestUser(admin, owner.id), deleteTestUser(admin, otherUser.id)]);
  };
  // The signup trigger seeds a settings row. Remove it so both users start
  // without one, as the fixture contract requires.
  const { error } = await admin
    .from('user_settings')
    .delete()
    .in('user_id', [owner.id, otherUser.id]);
  if (error) {
    await deleteUsers();
    throw error;
  }
  return {
    repository: createSupabaseUserSettingsRepository(admin),
    ownerId: parseUserId(owner.id),
    otherUserId: parseUserId(otherUser.id),
    dispose: deleteUsers,
  };
});
