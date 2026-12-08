// Behavior that every ItemRepository implementation must share. Each
// backend's test file calls this with its own fixture.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UserId } from '@/lib/auth/user-id';
import type { ItemRepository, ItemSummary } from '@/lib/repositories/items';
import { waitForNextMillisecond } from '../helpers/clock';

/** A repository plus two users without items in its backing store. */
export type ItemFixture = {
  readonly repository: ItemRepository
  readonly ownerId: UserId
  readonly otherUserId: UserId
  /** Puts the item into the failed state, as a pipeline run would. */
  readonly markItemFailed: (itemId: string, errorMessage: string) => Promise<void>
  readonly dispose: () => Promise<void>
}

// An item id that no backend can have issued. It is not a UUID, so it also
// checks that a malformed id is reported as missing instead of throwing.
const UNKNOWN_ITEM_ID = 'unknown-item';

const LIST_ALL = { limit: 100, readState: 'any' } as const;

/** Registers the shared ItemRepository tests. */
export function describeItemRepository(
  backendName: string,
  createFixture: () => Promise<ItemFixture>,
): void {
  describe(`ItemRepository (${backendName})`, () => {
    let fixture: ItemFixture;

    beforeEach(async () => {
      fixture = await createFixture();
    });

    afterEach(async () => {
      await fixture.dispose();
    });

    async function insertBookmarkFor(
      userId: UserId,
      url: string,
      title: string | null,
    ): Promise<string> {
      const outcome = await fixture.repository.insertBookmark({ userId, url, title });
      if (outcome.kind !== 'inserted') {
        throw new Error(`could not insert ${url}`);
      }
      return outcome.itemId;
    }

    async function insertOwnerBookmark(url: string): Promise<string> {
      return insertBookmarkFor(fixture.ownerId, url, null);
    }

    async function listOwnerItems(): Promise<readonly ItemSummary[]> {
      return fixture.repository.listItems(fixture.ownerId, LIST_ALL);
    }

    it('should_list_a_new_bookmark_as_a_pending_unread_item', async () => {
      const itemId = await insertBookmarkFor(fixture.ownerId, 'https://example.com/a', 'Example');

      const items = await listOwnerItems();

      expect(items).toEqual([
        {
          id: itemId,
          userId: fixture.ownerId,
          url: 'https://example.com/a',
          title: 'Example',
          summaryShort: null,
          summaryLong: null,
          processStatus: 'pending',
          errorMessage: null,
          sourceType: 'bookmark',
          isRead: false,
          createdAt: expect.any(Date),
        },
      ]);
    });

    it('should_report_a_duplicate_url_of_the_same_user', async () => {
      await insertOwnerBookmark('https://example.com/a');

      const outcome = await fixture.repository.insertBookmark({
        userId: fixture.ownerId,
        url: 'https://example.com/a',
        title: null,
      });

      expect(outcome).toEqual({ kind: 'duplicate_url' });
    });

    it('should_accept_a_url_that_another_user_saved', async () => {
      await insertOwnerBookmark('https://example.com/a');

      const outcome = await fixture.repository.insertBookmark({
        userId: fixture.otherUserId,
        url: 'https://example.com/a',
        title: null,
      });

      expect(outcome.kind).toBe('inserted');
    });

    it('should_list_items_newest_first', async () => {
      await insertOwnerBookmark('https://example.com/first');
      await waitForNextMillisecond();
      await insertOwnerBookmark('https://example.com/second');

      const items = await listOwnerItems();

      expect(items.map((item) => item.url)).toEqual([
        'https://example.com/second',
        'https://example.com/first',
      ]);
    });

    it('should_list_no_more_items_than_the_limit', async () => {
      await insertOwnerBookmark('https://example.com/first');
      await waitForNextMillisecond();
      await insertOwnerBookmark('https://example.com/second');

      const items = await fixture.repository.listItems(fixture.ownerId, {
        limit: 1,
        readState: 'any',
      });

      expect(items.map((item) => item.url)).toEqual(['https://example.com/second']);
    });

    it('should_list_only_unread_items_when_asked', async () => {
      const readItemId = await insertOwnerBookmark('https://example.com/read');
      await insertOwnerBookmark('https://example.com/unread');
      await fixture.repository.markItemRead(fixture.ownerId, readItemId);

      const items = await fixture.repository.listItems(fixture.ownerId, {
        limit: 100,
        readState: 'unread',
      });

      expect(items.map((item) => item.url)).toEqual(['https://example.com/unread']);
    });

    it('should_list_only_read_items_when_asked', async () => {
      const readItemId = await insertOwnerBookmark('https://example.com/read');
      await insertOwnerBookmark('https://example.com/unread');
      await fixture.repository.markItemRead(fixture.ownerId, readItemId);

      const items = await fixture.repository.listItems(fixture.ownerId, {
        limit: 100,
        readState: 'read',
      });

      expect(items.map((item) => item.url)).toEqual(['https://example.com/read']);
    });

    it('should_not_list_another_users_items', async () => {
      await insertBookmarkFor(fixture.otherUserId, 'https://example.com/other', null);

      const items = await listOwnerItems();

      expect(items).toEqual([]);
    });

    it('should_report_updated_when_the_owner_marks_an_item_read', async () => {
      const itemId = await insertOwnerBookmark('https://example.com/a');

      const outcome = await fixture.repository.markItemRead(fixture.ownerId, itemId);

      expect(outcome).toBe('updated');
    });

    it('should_keep_an_item_unread_when_another_user_marks_it_read', async () => {
      const itemId = await insertOwnerBookmark('https://example.com/a');

      const outcome = await fixture.repository.markItemRead(fixture.otherUserId, itemId);

      expect(outcome).toBe('not_found');
      const [item] = await listOwnerItems();
      expect(item?.isRead).toBe(false);
    });

    it('should_report_not_found_when_marking_an_unknown_item_read', async () => {
      const outcome = await fixture.repository.markItemRead(fixture.ownerId, UNKNOWN_ITEM_ID);

      expect(outcome).toBe('not_found');
    });

    it('should_reset_a_requeued_failed_item_to_pending_without_an_error', async () => {
      const itemId = await insertOwnerBookmark('https://example.com/a');
      await fixture.markItemFailed(itemId, 'scrape failed');

      const outcome = await fixture.repository.requeueItem(fixture.ownerId, itemId);

      expect(outcome).toBe('updated');
      const [item] = await listOwnerItems();
      expect(item).toMatchObject({ processStatus: 'pending', errorMessage: null });
    });

    it('should_keep_an_item_failed_when_another_user_requeues_it', async () => {
      const itemId = await insertOwnerBookmark('https://example.com/a');
      await fixture.markItemFailed(itemId, 'scrape failed');

      const outcome = await fixture.repository.requeueItem(fixture.otherUserId, itemId);

      expect(outcome).toBe('not_found');
      const [item] = await listOwnerItems();
      expect(item?.processStatus).toBe('failed');
    });

    it('should_report_not_found_when_requeueing_an_unknown_item', async () => {
      const outcome = await fixture.repository.requeueItem(fixture.ownerId, UNKNOWN_ITEM_ID);

      expect(outcome).toBe('not_found');
    });

    it('should_not_list_a_deleted_item', async () => {
      const itemId = await insertOwnerBookmark('https://example.com/a');

      const outcome = await fixture.repository.deleteItem(fixture.ownerId, itemId);

      expect(outcome).toBe('deleted');
      expect(await listOwnerItems()).toEqual([]);
    });

    it('should_keep_an_item_that_another_user_tried_to_delete', async () => {
      const itemId = await insertOwnerBookmark('https://example.com/a');

      const outcome = await fixture.repository.deleteItem(fixture.otherUserId, itemId);

      expect(outcome).toBe('not_found');
      expect(await listOwnerItems()).toHaveLength(1);
    });

    it('should_report_not_found_when_deleting_an_unknown_item', async () => {
      const outcome = await fixture.repository.deleteItem(fixture.ownerId, UNKNOWN_ITEM_ID);

      expect(outcome).toBe('not_found');
    });
  });
}
