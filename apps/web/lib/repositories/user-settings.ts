import type { UserId } from '@/lib/auth/user-id';

/** A user's AI configuration, with defaults filled in for unsaved fields. */
export type UserSettings = {
  readonly aiProvider: string
  readonly aiModel: string
  readonly aiSummaryLanguage: string
  /** Null means the pipeline uses its built-in prompt. */
  readonly aiCustomPrompt: string | null
  /** AES-256-GCM envelope from lib/crypto/aes.ts; null until the user saves a key. */
  readonly encryptedApiKey: string | null
}

/**
 * Fields to change in a save. An absent field keeps its stored value, while
 * `aiCustomPrompt: null` clears the prompt.
 */
export type UserSettingsUpdate = {
  readonly aiProvider?: string
  readonly aiModel?: string
  readonly aiSummaryLanguage?: string
  readonly aiCustomPrompt?: string | null
  readonly encryptedApiKey?: string
}

/** Storage for per-user AI settings. A user has at most one settings record. */
export type UserSettingsRepository = {
  /**
   * Returns the user's settings. A user who never saved any gets the
   * defaults from @swish/shared/defaults.
   */
  loadSettings(userId: UserId): Promise<UserSettings>
  /** Applies `update`, and creates the record when the user has none yet. */
  saveSettings(userId: UserId, update: UserSettingsUpdate): Promise<void>
}
