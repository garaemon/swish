import type { SupabaseClient } from '@supabase/supabase-js';
import { getMarkdownConverter } from '@/lib/cloudflare/markdown-converter';
import type { UserId } from '@/lib/auth/user-id';
import { decryptString } from '@/lib/crypto/aes';
import { createServiceRepositories } from '@/lib/repositories';
import type { UserSettingsRepository } from '@/lib/repositories/user-settings';
import { createSupabaseServiceClient } from '@/lib/supabase/service';
import type { Database } from '@/lib/supabase/types';
import { scrapeUrl, type MarkdownConverter } from './scrape';
import { markCompleted, markFailed, markProcessing } from './status';
import { summarize } from './summarize';

type Client = SupabaseClient<Database>

export type RunPipelineInput = {
  itemId: string
  userId: UserId
}

type ResolvedAiSettings = {
  apiKey: string
  aiModel: string
  outputLanguage: string
  customPrompt: string | null
}

/**
 * Orchestrates the background bookmark pipeline:
 *   pending -> processing -> (scrape + summarize) -> completed | failed
 *
 * Uses the service-role client because it runs detached from the request.
 * Every read and write filters by both itemId and userId so that even if
 * a future caller invokes runPipeline with a mismatched pair the pipeline
 * cannot mutate another user's data. (Defense in depth: the API routes
 * that schedule the pipeline already verify ownership.)
 */
export async function runPipeline(
  input: RunPipelineInput,
  converter?: MarkdownConverter,
): Promise<void> {
  const supabase = createSupabaseServiceClient();
  const { userSettings } = createServiceRepositories();
  try {
    await markProcessing(supabase, input.itemId, input.userId);
    const url = await loadItemUrl(supabase, input.itemId, input.userId);
    // Item may have been deleted between scheduling and running. Skip
    // silently in that case rather than recording a misleading 'failed'.
    if (url === null) {
      return;
    }
    // Resolved inside the try so a missing AI binding marks the item failed
    // instead of throwing uncaught.
    const markdownConverter = converter ?? (await getMarkdownConverter());
    // Scrape and decrypt-settings are independent reads; run in parallel.
    // Trade-off: if the user has no API key configured (settings throws),
    // we still consume a fetch + Markdown conversion before failing. Acceptable
    // because Promise.all wins ~hundreds of ms in the happy path; the
    // wasted work in the unhappy path is bounded to one scrape.
    const [article, settings] = await Promise.all([
      scrapeUrl(url, markdownConverter),
      loadDecryptedSettings(userSettings, input.userId),
    ]);
    await persistScrape(
      supabase,
      input.itemId,
      input.userId,
      article.title,
      article.content,
    );
    const summary = await summarize({
      content: article.content,
      language: settings.outputLanguage,
      customPrompt: settings.customPrompt,
      apiKey: settings.apiKey,
      model: settings.aiModel,
    });
    await persistSummary(
      supabase,
      input.itemId,
      input.userId,
      summary.summaryShort,
      summary.summaryLong,
    );
    await markCompleted(supabase, input.itemId, input.userId);
  } catch (cause) {
    // The item may have been deleted while the pipeline was running;
    // markFailed will then update zero rows, which is benign.
    await markFailed(supabase, input.itemId, input.userId, cause);
  }
}

async function loadItemUrl(
  supabase: Client,
  itemId: string,
  userId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('items')
    .select('url')
    .eq('id', itemId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data?.url ?? null;
}

async function persistScrape(
  supabase: Client,
  itemId: string,
  userId: string,
  title: string | null,
  content: string,
): Promise<void> {
  const { error } = await supabase
    .from('items')
    .update({ title, content_text: content })
    .eq('id', itemId)
    .eq('user_id', userId);
  if (error) {
    throw error;
  }
}

async function loadDecryptedSettings(
  userSettings: UserSettingsRepository,
  userId: UserId,
): Promise<ResolvedAiSettings> {
  const settings = await userSettings.loadSettings(userId);
  if (!settings.encryptedApiKey) {
    throw new Error('No API key configured for user — set one in /settings');
  }
  return {
    apiKey: decryptString(settings.encryptedApiKey),
    aiModel: settings.aiModel,
    outputLanguage: settings.aiSummaryLanguage,
    customPrompt: settings.aiCustomPrompt,
  };
}

async function persistSummary(
  supabase: Client,
  itemId: string,
  userId: string,
  short: string,
  long: string,
): Promise<void> {
  const { error } = await supabase
    .from('items')
    .update({ summary_short: short, summary_long: long })
    .eq('id', itemId)
    .eq('user_id', userId);
  if (error) {
    throw error;
  }
}
