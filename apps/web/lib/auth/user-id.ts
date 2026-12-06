/**
 * Id of a user account. A plain string becomes a UserId only where its
 * source vouches for it: a verified session or PAT, or a row the database
 * stores for that user. Repository calls take a UserId, so the compiler
 * rejects other ids, such as an item id, in the owner position.
 */
export type UserId = string & { readonly __brand: 'UserId' }

/**
 * Converts a user id from a trusted source into a UserId.
 *
 * Throws when the id is empty.
 */
export function parseUserId(raw: string): UserId {
  if (raw.length === 0) {
    throw new Error('user id must not be empty');
  }
  // A brand exists only at compile time, so a cast is the only way to attach it.
  return raw as UserId;
}
