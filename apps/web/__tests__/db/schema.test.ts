import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_AI_MODEL } from '@swish/shared/defaults';
import { createMigratedTestD1, type MigratedTestD1 } from '../helpers/d1';

const ALICE_ID = 'user-alice';
const BOB_ID = 'user-bob';

let testD1: MigratedTestD1;

async function insertUser(id: string): Promise<void> {
  await testD1.d1
    .prepare('INSERT INTO user (id, name, email) VALUES (?, ?, ?)')
    .bind(id, id, `${id}@example.com`)
    .run();
}

async function insertItem(id: string, userId: string, url: string): Promise<void> {
  await testD1.d1
    .prepare(
      "INSERT INTO items (id, user_id, url, source_type) VALUES (?, ?, ?, 'bookmark')",
    )
    .bind(id, userId, url)
    .run();
}

async function insertTag(id: string, userId: string, name: string): Promise<void> {
  await testD1.d1
    .prepare('INSERT INTO tags (id, user_id, name) VALUES (?, ?, ?)')
    .bind(id, userId, name)
    .run();
}

async function countRows(table: string): Promise<number> {
  const row = await testD1.d1
    .prepare(`SELECT count(*) AS total FROM ${table}`)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

beforeEach(async () => {
  testD1 = await createMigratedTestD1();
  await insertUser(ALICE_ID);
  await insertUser(BOB_ID);
});

afterEach(async () => {
  await testD1.dispose();
});

describe('D1 schema', () => {
  it('should_delete_items_when_their_user_is_deleted', async () => {
    await insertItem('item-1', ALICE_ID, 'https://example.com/a');

    await testD1.d1.prepare('DELETE FROM user WHERE id = ?').bind(ALICE_ID).run();

    expect(await countRows('items')).toBe(0);
  });

  it('should_reject_a_duplicate_url_for_the_same_user', async () => {
    await insertItem('item-1', ALICE_ID, 'https://example.com/a');

    const duplicateInsert = insertItem('item-2', ALICE_ID, 'https://example.com/a');

    await expect(duplicateInsert).rejects.toThrow(/UNIQUE constraint failed/);
  });

  it('should_allow_the_same_url_for_different_users', async () => {
    await insertItem('item-1', ALICE_ID, 'https://example.com/a');

    await insertItem('item-2', BOB_ID, 'https://example.com/a');

    expect(await countRows('items')).toBe(2);
  });

  it('should_reject_an_unknown_process_status', async () => {
    const invalidInsert = testD1.d1
      .prepare(
        "INSERT INTO items (id, user_id, url, source_type, process_status) VALUES (?, ?, ?, 'bookmark', 'unknown')",
      )
      .bind('item-1', ALICE_ID, 'https://example.com/a')
      .run();

    await expect(invalidInsert).rejects.toThrow(/CHECK constraint failed/);
  });

  it('should_allow_tagging_an_item_with_the_same_users_tag', async () => {
    await insertItem('item-1', ALICE_ID, 'https://example.com/a');
    await insertTag('tag-1', ALICE_ID, 'news');

    await testD1.d1
      .prepare('INSERT INTO item_tags (item_id, tag_id, user_id) VALUES (?, ?, ?)')
      .bind('item-1', 'tag-1', ALICE_ID)
      .run();

    expect(await countRows('item_tags')).toBe(1);
  });

  it('should_reject_tagging_an_item_with_another_users_tag', async () => {
    await insertItem('item-1', ALICE_ID, 'https://example.com/a');
    await insertTag('tag-1', BOB_ID, 'news');

    const crossUserTagging = testD1.d1
      .prepare('INSERT INTO item_tags (item_id, tag_id, user_id) VALUES (?, ?, ?)')
      .bind('item-1', 'tag-1', ALICE_ID)
      .run();

    await expect(crossUserTagging).rejects.toThrow(/FOREIGN KEY constraint failed/);
  });

  it('should_reject_tagging_another_users_item', async () => {
    await insertItem('item-1', BOB_ID, 'https://example.com/a');
    await insertTag('tag-1', ALICE_ID, 'news');

    const crossUserTagging = testD1.d1
      .prepare('INSERT INTO item_tags (item_id, tag_id, user_id) VALUES (?, ?, ?)')
      .bind('item-1', 'tag-1', ALICE_ID)
      .run();

    await expect(crossUserTagging).rejects.toThrow(/FOREIGN KEY constraint failed/);
  });

  it('should_fill_created_at_no_earlier_than_the_insert_when_omitted', async () => {
    const beforeInsertMs = Date.now();

    await insertItem('item-1', ALICE_ID, 'https://example.com/a');

    const row = await testD1.d1
      .prepare('SELECT created_at FROM items WHERE id = ?')
      .bind('item-1')
      .first<{ created_at: number }>();
    expect(row?.created_at).toBeGreaterThanOrEqual(beforeInsertMs - 1000);
  });

  it('should_fill_created_at_no_later_than_the_insert_when_omitted', async () => {
    await insertItem('item-1', ALICE_ID, 'https://example.com/a');

    const row = await testD1.d1
      .prepare('SELECT created_at FROM items WHERE id = ?')
      .bind('item-1')
      .first<{ created_at: number }>();
    expect(row?.created_at).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('should_default_ai_model_to_the_shared_default', async () => {
    await testD1.d1
      .prepare('INSERT INTO user_settings (user_id) VALUES (?)')
      .bind(ALICE_ID)
      .run();

    const row = await testD1.d1
      .prepare('SELECT ai_model FROM user_settings WHERE user_id = ?')
      .bind(ALICE_ID)
      .first<{ ai_model: string }>();
    expect(row?.ai_model).toBe(DEFAULT_AI_MODEL);
  });

  it('should_clear_feed_id_when_the_feed_is_deleted', async () => {
    await testD1.d1
      .prepare('INSERT INTO feeds (id, user_id, xml_url) VALUES (?, ?, ?)')
      .bind('feed-1', ALICE_ID, 'https://example.com/feed.xml')
      .run();
    await testD1.d1
      .prepare(
        "INSERT INTO items (id, user_id, url, source_type, feed_id) VALUES (?, ?, ?, 'rss', ?)",
      )
      .bind('item-1', ALICE_ID, 'https://example.com/a', 'feed-1')
      .run();

    await testD1.d1.prepare('DELETE FROM feeds WHERE id = ?').bind('feed-1').run();

    const row = await testD1.d1
      .prepare('SELECT feed_id FROM items WHERE id = ?')
      .bind('item-1')
      .first<{ feed_id: string | null }>();
    expect(row?.feed_id).toBeNull();
  });
});
