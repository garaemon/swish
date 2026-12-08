import type { SupabaseClient } from '@supabase/supabase-js';
import { parseUserId, type UserId } from '@/lib/auth/user-id';
import { PROCESS_STATUSES, SOURCE_TYPES } from '@/lib/db/schema';
import type { Database } from '@/lib/supabase/types';
import type {
  InsertBookmarkOutcome,
  ItemListOptions,
  ItemRepository,
  ItemSummary,
  NewBookmark,
  ProcessStatus,
  SourceType,
} from '../items';
import type { DeleteOutcome, UpdateOutcome } from '../outcomes';
import { isUuid } from './uuid';

type ItemRow = Pick<
  Database['public']['Tables']['items']['Row'],
  | 'id'
  | 'user_id'
  | 'url'
  | 'title'
  | 'summary_short'
  | 'summary_long'
  | 'process_status'
  | 'error_message'
  | 'source_type'
  | 'is_read'
  | 'created_at'
>

type ItemChange = Database['public']['Tables']['items']['Update']

const ITEM_SUMMARY_COLUMNS =
  'id, user_id, url, title, summary_short, summary_long, process_status, error_message, source_type, is_read, created_at';

// Postgres unique_violation. items has UNIQUE(user_id, url).
const UNIQUE_VIOLATION = '23505';

function isProcessStatus(value: string): value is ProcessStatus {
  return PROCESS_STATUSES.some((status) => status === value);
}

function isSourceType(value: string): value is SourceType {
  return SOURCE_TYPES.some((sourceType) => sourceType === value);
}

// The columns are nullable only because they have defaults. A null or an
// unknown value therefore means the schema drifted, so the read fails loudly.
function toItemSummary(row: ItemRow): ItemSummary {
  const { process_status: status, source_type: sourceType } = row;
  if (status === null || !isProcessStatus(status)) {
    throw new Error(`items ${row.id} has an unknown process_status: ${String(status)}`);
  }
  if (!isSourceType(sourceType)) {
    throw new Error(`items ${row.id} has an unknown source_type: ${sourceType}`);
  }
  if (row.is_read === null || row.created_at === null) {
    throw new Error(`items ${row.id} has no is_read or created_at`);
  }
  return {
    id: row.id,
    userId: parseUserId(row.user_id),
    url: row.url,
    title: row.title,
    summaryShort: row.summary_short,
    summaryLong: row.summary_long,
    processStatus: status,
    errorMessage: row.error_message,
    sourceType,
    isRead: row.is_read,
    createdAt: new Date(row.created_at),
  };
}

/**
 * Returns an ItemRepository backed by the given client. Every query filters
 * by user_id, so the repository is safe to use with the service-role
 * client, which bypasses RLS.
 */
export function createSupabaseItemRepository(supabase: SupabaseClient<Database>): ItemRepository {
  // Applies `change` to the user's item and reports whether a row matched.
  async function updateItem(
    userId: UserId,
    itemId: string,
    change: ItemChange,
  ): Promise<UpdateOutcome> {
    if (!isUuid(itemId)) {
      return 'not_found';
    }
    const { data, error } = await supabase
      .from('items')
      .update(change)
      .eq('id', itemId)
      .eq('user_id', userId)
      .select('id');
    if (error) {
      throw error;
    }
    return data.length > 0 ? 'updated' : 'not_found';
  }

  return {
    async insertBookmark(bookmark: NewBookmark): Promise<InsertBookmarkOutcome> {
      const { data, error } = await supabase
        .from('items')
        .insert({
          user_id: bookmark.userId,
          url: bookmark.url,
          title: bookmark.title,
          source_type: 'bookmark',
        })
        .select('id')
        .single();
      if (error?.code === UNIQUE_VIOLATION) {
        return { kind: 'duplicate_url' };
      }
      if (error) {
        throw error;
      }
      return { kind: 'inserted', itemId: data.id };
    },

    async listItems(userId: UserId, options: ItemListOptions): Promise<readonly ItemSummary[]> {
      const userItems = supabase.from('items').select(ITEM_SUMMARY_COLUMNS).eq('user_id', userId);
      const filteredItems =
        options.readState === 'any'
          ? userItems
          : userItems.eq('is_read', options.readState === 'read');
      // The id breaks ties, so rows created in the same instant still come
      // back in the same order on every call.
      const { data, error } = await filteredItems
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(options.limit);
      if (error) {
        throw error;
      }
      return data.map(toItemSummary);
    },

    async markItemRead(userId: UserId, itemId: string): Promise<UpdateOutcome> {
      return updateItem(userId, itemId, { is_read: true });
    },

    async requeueItem(userId: UserId, itemId: string): Promise<UpdateOutcome> {
      return updateItem(userId, itemId, { process_status: 'pending', error_message: null });
    },

    async deleteItem(userId: UserId, itemId: string): Promise<DeleteOutcome> {
      if (!isUuid(itemId)) {
        return 'not_found';
      }
      const { data, error } = await supabase
        .from('items')
        .delete()
        .eq('id', itemId)
        .eq('user_id', userId)
        .select('id');
      if (error) {
        throw error;
      }
      return data.length > 0 ? 'deleted' : 'not_found';
    },
  };
}
