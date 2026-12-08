import type { UserId } from '@/lib/auth/user-id';
import type { PROCESS_STATUSES, SOURCE_TYPES } from '@/lib/db/schema';
import type { DeleteOutcome, UpdateOutcome } from './outcomes';

/** Pipeline state of an item, from scheduling through scrape and summary. */
export type ProcessStatus = (typeof PROCESS_STATUSES)[number]

/** Where an item came from: a saved bookmark or an RSS feed entry. */
export type SourceType = (typeof SOURCE_TYPES)[number]

/** An item as a list shows it: every field except the scraped article. */
export type ItemSummary = {
  readonly id: string
  readonly userId: UserId
  readonly url: string
  /** Null until the user or the scraper supplies one. */
  readonly title: string | null
  readonly summaryShort: string | null
  readonly summaryLong: string | null
  readonly processStatus: ProcessStatus
  /** The reason of the last pipeline failure; null after a reset. */
  readonly errorMessage: string | null
  readonly sourceType: SourceType
  readonly isRead: boolean
  readonly createdAt: Date
}

/** The fields a caller supplies to save a URL as a bookmark. */
export type NewBookmark = {
  readonly userId: UserId
  readonly url: string
  readonly title: string | null
}

/** Result of saving a bookmark. A user can save each URL only once. */
export type InsertBookmarkOutcome =
  | { readonly kind: 'inserted'; readonly itemId: string }
  | { readonly kind: 'duplicate_url' }

/** Which items a list returns, by read state. */
export type ReadStateFilter = 'read' | 'unread' | 'any'

/** Options of a list query. */
export type ItemListOptions = {
  /** Maximum number of items, at least 1. */
  readonly limit: number
  readonly readState: ReadStateFilter
}

/**
 * Storage for saved items. Every method that reads or changes an item takes
 * the owner's UserId, so one user can never see or change another user's
 * item.
 *
 * An item id that does not exist, including a malformed one, behaves like
 * an item of another user: changes report `not_found` and do nothing.
 */
export type ItemRepository = {
  /** Saves a new pending, unread bookmark. */
  insertBookmark(bookmark: NewBookmark): Promise<InsertBookmarkOutcome>
  /** Returns the user's items, newest first by creation time. */
  listItems(userId: UserId, options: ItemListOptions): Promise<readonly ItemSummary[]>
  /** Marks the item read, which moves it out of the inbox. */
  markItemRead(userId: UserId, itemId: string): Promise<UpdateOutcome>
  /** Resets the item to pending and clears its error, ready for a new run. */
  requeueItem(userId: UserId, itemId: string): Promise<UpdateOutcome>
  /** Deletes the item together with its tag links. */
  deleteItem(userId: UserId, itemId: string): Promise<DeleteOutcome>
}
