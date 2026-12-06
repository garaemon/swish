import type { UserId } from '@/lib/auth/user-id';

/** A stored Personal Access Token. The JWT itself is never stored. */
export type PersonalAccessToken = {
  /** Equals the `jti` claim of the issued JWT. */
  readonly id: string
  readonly userId: UserId
  readonly name: string
  readonly createdAt: Date
  /** Null means the token never expires. */
  readonly expiresAt: Date | null
  readonly lastUsedAt: Date | null
}

/** The fields a caller supplies to store a new token. */
export type NewPersonalAccessToken = {
  readonly userId: UserId
  readonly name: string
  readonly expiresAt: Date
}

/**
 * Result of a delete: `not_found` covers both a missing token and a token
 * owned by another user, so callers cannot tell the two apart.
 */
export type DeleteOutcome = 'deleted' | 'not_found'

/**
 * Storage for Personal Access Tokens. Every method that reads or changes a
 * token takes the owner's UserId, so one user can never see or revoke
 * another user's token.
 *
 * A token id that does not exist, including a malformed one, behaves like
 * a token of another user: lookups return null, and changes do nothing.
 */
export type PersonalAccessTokenRepository = {
  /** Stores a token and returns its new id, which becomes the JWT `jti`. */
  insertToken(token: NewPersonalAccessToken): Promise<string>
  /** Returns the token, or null when it does not exist for this user. */
  findToken(userId: UserId, tokenId: string): Promise<PersonalAccessToken | null>
  /** Returns the user's tokens, newest first by creation time. */
  listTokens(userId: UserId): Promise<readonly PersonalAccessToken[]>
  /** Records that the token authenticated a request at `usedAt`. */
  recordTokenUse(userId: UserId, tokenId: string, usedAt: Date): Promise<void>
  /** Deletes the token, which revokes every JWT issued for it. */
  deleteToken(userId: UserId, tokenId: string): Promise<DeleteOutcome>
}
