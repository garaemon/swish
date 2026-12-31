const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Returns whether `id` fits a Postgres uuid column. The column rejects other
 * text with error 22P02, while such an id cannot match any row, so callers
 * treat it as missing instead of querying.
 */
export function isUuid(id: string): boolean {
  return UUID_PATTERN.test(id);
}
