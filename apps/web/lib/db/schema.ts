/**
 * Drizzle schema for the Swish D1 database, the source for the SQL
 * migrations in drizzle/migrations. Run `pnpm db:generate` after editing it.
 */
import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import {
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PROVIDER,
  DEFAULT_AI_SUMMARY_LANGUAGE,
} from '@swish/shared/defaults';

// SQLite has no timestamp type. Timestamps are stored as integer epoch
// milliseconds; the SQL default keeps raw INSERTs (migrations, wrangler
// d1 execute) consistent with inserts made through Drizzle.
const CURRENT_EPOCH_MS = sql`(cast(unixepoch('subsec') * 1000 as integer))`;

function createTimestampColumn(columnName: string) {
  return integer(columnName, { mode: 'timestamp_ms' });
}

function createRecordedAtColumn(columnName: string) {
  return createTimestampColumn(columnName).notNull().default(CURRENT_EPOCH_MS);
}

function createIdColumn() {
  return text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
}

/**
 * Pipeline states of an item, from scheduling through scrape and summary.
 *
 * TODO(garaemon): Derive ProcessStatus in lib/pipeline/status.ts from this
 * list when the pipeline moves to D1. https://github.com/garaemon/swish/issues/44
 */
export const PROCESS_STATUSES = ['pending', 'processing', 'completed', 'failed'] as const;
/** Where an item came from: a saved bookmark or an RSS feed entry. */
export const SOURCE_TYPES = ['bookmark', 'rss'] as const;

/**
 * Builds a CHECK expression that limits the column to the given literals.
 * The literals are compile-time constants of this module, never user input.
 */
function createAllowedValuesCheck(
  column: AnySQLiteColumn,
  allowedValues: readonly string[],
): SQL {
  const quotedValues = allowedValues
    .map((value) => `'${value.replaceAll("'", "''")}'`)
    .join(', ');
  return sql`${column} in (${sql.raw(quotedValues)})`;
}

/**
 * Account table owned by Better Auth. Column names follow Better Auth's core
 * `user` schema so the auth library can adopt this table as-is; every other
 * table references it instead of a separate profiles table.
 */
export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: createRecordedAtColumn('created_at'),
  updatedAt: createRecordedAtColumn('updated_at').$onUpdate(() => new Date()),
});

/**
 * Per-user AI configuration, one row per user.
 *
 * The column defaults are baked into the migration SQL so raw INSERTs get them
 * too. Changing a value in @swish/shared/defaults therefore needs
 * `pnpm db:generate`; the CI drift check fails until it runs. The generated
 * migration rebuilds this table, which is safe because no table references it.
 */
export const userSettings = sqliteTable('user_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  aiProvider: text('ai_provider').notNull().default(DEFAULT_AI_PROVIDER),
  aiModel: text('ai_model').notNull().default(DEFAULT_AI_MODEL),
  // AES-256-GCM envelope (`v1:iv:ct:tag`) produced by lib/crypto/aes.ts.
  encryptedApiKey: text('encrypted_api_key'),
  aiSummaryLanguage: text('ai_summary_language').notNull().default(DEFAULT_AI_SUMMARY_LANGUAGE),
  aiCustomPrompt: text('ai_custom_prompt'),
  updatedAt: createRecordedAtColumn('updated_at').$onUpdate(() => new Date()),
});

/** Revocable records of the Personal Access Tokens issued to each user. */
export const personalAccessTokens = sqliteTable(
  'personal_access_tokens',
  {
    // Equals the `jti` claim of the issued JWT; revoking deletes the row.
    id: createIdColumn(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    expiresAt: createTimestampColumn('expires_at'),
    lastUsedAt: createTimestampColumn('last_used_at'),
    createdAt: createRecordedAtColumn('created_at'),
  },
  (table) => [index('personal_access_tokens_user_idx').on(table.userId)],
);

/** RSS feeds a user subscribes to. */
export const feeds = sqliteTable(
  'feeds',
  {
    id: createIdColumn(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    xmlUrl: text('xml_url').notNull(),
    siteUrl: text('site_url'),
    title: text('title'),
    lastFetchedAt: createTimestampColumn('last_fetched_at'),
    createdAt: createRecordedAtColumn('created_at'),
  },
  (table) => [unique('feeds_user_xml_url_unique').on(table.userId, table.xmlUrl)],
);

/** Bookmarks and feed entries in a user's inbox, with their pipeline output. */
export const items = sqliteTable(
  'items',
  {
    id: createIdColumn(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    title: text('title'),
    contentText: text('content_text'),
    summaryShort: text('summary_short'),
    summaryLong: text('summary_long'),
    processStatus: text('process_status', { enum: PROCESS_STATUSES })
      .notNull()
      .default('pending'),
    errorMessage: text('error_message'),
    sourceType: text('source_type', { enum: SOURCE_TYPES }).notNull(),
    // TODO(garaemon): Check in the repository layer that the feed belongs to
    // the same user. A composite foreign key cannot do it: ON DELETE SET NULL
    // would null user_id too. https://github.com/garaemon/swish/issues/44
    feedId: text('feed_id').references(() => feeds.id, { onDelete: 'set null' }),
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    savedAt: createRecordedAtColumn('saved_at'),
    createdAt: createRecordedAtColumn('created_at'),
  },
  (table) => [
    unique('items_user_url_unique').on(table.userId, table.url),
    // Target of the composite foreign key from item_tags.
    unique('items_id_user_unique').on(table.id, table.userId),
    // The inbox query filters by user and read state and sorts by recency;
    // id breaks ties between rows created in the same millisecond.
    index('items_user_inbox_idx').on(table.userId, table.isRead, table.createdAt, table.id),
    index('items_process_status_idx').on(table.processStatus),
    // Deleting a feed nulls feed_id on its items; without this index SQLite
    // scans every item to find them.
    index('items_feed_idx').on(table.feedId),
    check(
      'items_process_status_check',
      createAllowedValuesCheck(table.processStatus, PROCESS_STATUSES),
    ),
    check('items_source_type_check', createAllowedValuesCheck(table.sourceType, SOURCE_TYPES)),
  ],
);

/** Tag names, unique per user. */
export const tags = sqliteTable(
  'tags',
  {
    id: createIdColumn(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: createRecordedAtColumn('created_at'),
  },
  (table) => [
    unique('tags_user_name_unique').on(table.userId, table.name),
    // Target of the composite foreign key from item_tags.
    unique('tags_id_user_unique').on(table.id, table.userId),
  ],
);

/**
 * Item-to-tag links. user_id appears in both composite foreign keys, so the
 * database rejects linking an item to a tag owned by a different user. D1 has
 * no row-level security to enforce that ownership rule.
 */
export const itemTags = sqliteTable(
  'item_tags',
  {
    itemId: text('item_id').notNull(),
    tagId: text('tag_id').notNull(),
    userId: text('user_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.tagId] }),
    foreignKey({
      name: 'item_tags_item_fk',
      columns: [table.itemId, table.userId],
      foreignColumns: [items.id, items.userId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'item_tags_tag_fk',
      columns: [table.tagId, table.userId],
      foreignColumns: [tags.id, tags.userId],
    }).onDelete('cascade'),
    index('item_tags_tag_idx').on(table.tagId),
  ],
);
