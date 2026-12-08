import { parseUserId } from '@/lib/auth/user-id';
import { createSupabaseItemRepository } from '@/lib/repositories/supabase/items';
import { createAdminClient, createTestUser, deleteTestUser } from '../../helpers/supabase-admin';
import { describeItemRepository } from '../../repositories/items.contract';

describeItemRepository('Supabase', async () => {
  const admin = createAdminClient();
  const [owner, otherUser] = await Promise.all([createTestUser(admin), createTestUser(admin)]);
  return {
    repository: createSupabaseItemRepository(admin),
    ownerId: parseUserId(owner.id),
    otherUserId: parseUserId(otherUser.id),
    markItemFailed: async (itemId, errorMessage) => {
      const { error } = await admin
        .from('items')
        .update({ process_status: 'failed', error_message: errorMessage })
        .eq('id', itemId);
      if (error) {
        throw error;
      }
    },
    dispose: async () => {
      await Promise.all([deleteTestUser(admin, owner.id), deleteTestUser(admin, otherUser.id)]);
    },
  };
});
