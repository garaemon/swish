/**
 * Result of a delete. `not_found` covers both a missing record and a record
 * owned by another user, so callers cannot tell the two apart.
 */
export type DeleteOutcome = 'deleted' | 'not_found'

/** Result of an update, with the same `not_found` rule as DeleteOutcome. */
export type UpdateOutcome = 'updated' | 'not_found'
