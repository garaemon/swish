import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseUserId } from '@/lib/auth/user-id';
import { encryptString } from '@/lib/crypto/aes';
import { runPipeline } from '@/lib/pipeline/run';
import type { MarkdownConversionResult, MarkdownConverter } from '@/lib/pipeline/scrape';
import { ProcessStatus } from '@/lib/pipeline/status';
import {
  createAdminClient,
  createTestUser,
  deleteTestUser,
} from '../../helpers/supabase-admin';

const SAMPLE_HTML = `<!doctype html>
<html>
  <head><title>Pipeline Article</title></head>
  <body>
    <article>
      <h1>Pipeline Article</h1>
      <p>This is the main content used to verify the pipeline orchestrator works end to end.</p>
      <p>The converter should surface this paragraph as the article body.</p>
    </article>
  </body>
</html>`;

// Markdown the Cloudflare converter would produce from SAMPLE_HTML. Injected
// so the pipeline can be exercised without a live Workers AI binding.
const SAMPLE_MARKDOWN = `# Pipeline Article

This is the main content used to verify the pipeline orchestrator works end to end.

The converter should surface this paragraph as the article body.`;

function createFakeConverter(result: MarkdownConversionResult): MarkdownConverter {
  return {
    toMarkdown: async () => result,
  };
}

const SAMPLE_CONVERTER = createFakeConverter({ format: 'markdown', data: SAMPLE_MARKDOWN });
const FAILING_CONVERTER = createFakeConverter({ format: 'error' });

const GEMINI_RESPONSE = {
  candidates: [
    {
      content: {
        parts: [
          {
            text: JSON.stringify({
              summary_short: 'A short summary for tests.',
              summary_long: '- Detail A\n- Detail B\n- Detail C',
            }),
          },
        ],
      },
    },
  ],
};

describe('runPipeline (orchestrator)', () => {
  let admin: SupabaseClient;
  let userId: string;
  let itemId: string;
  const originalFetch = globalThis.fetch;

  beforeAll(async () => {
    process.env.MASTER_KEY = process.env.MASTER_KEY || 'cGxhY2Vob2xkZXJfMzJfYnl0ZV9rZXlfdmFsdWVfMTIz';
    admin = createAdminClient();
    const user = await createTestUser(admin);
    userId = user.id;
    await admin
      .from('user_settings')
      .update({ encrypted_api_key: encryptString('fake-gemini-key') })
      .eq('user_id', userId);
  });

  afterAll(async () => {
    if (userId) {
      await deleteTestUser(admin, userId);
    }
    globalThis.fetch = originalFetch;
  });

  beforeEach(async () => {
    const { data } = await admin
      .from('items')
      .insert({
        user_id: userId,
        url: `https://test-${Date.now()}.example/article`,
        source_type: 'bookmark',
      })
      .select('id')
      .single();
    itemId = data!.id;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function readItem(): Promise<Record<string, unknown>> {
    const { data } = await admin
      .from('items')
      .select('process_status, summary_short, summary_long, title, content_text, error_message')
      .eq('id', itemId)
      .single();
    return data as Record<string, unknown>;
  }

  it('takes a pending item to completed with summaries populated', async () => {
    // Capture the original fetch so the mock can delegate non-mocked requests
    // (e.g. Supabase calls) to it instead of recursing into itself.
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('generativelanguage')) {
          return new Response(JSON.stringify(GEMINI_RESPONSE), { status: 200 });
        }
        if (url.startsWith('https://test-')) {
          return new Response(SAMPLE_HTML, {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          });
        }
        return realFetch(input, init);
      }),
    );

    await runPipeline({ itemId, userId: parseUserId(userId) }, SAMPLE_CONVERTER);

    const row = await readItem();
    expect(row.process_status).toBe(ProcessStatus.Completed);
    expect(row.summary_short).toBe('A short summary for tests.');
    expect(row.summary_long).toContain('Detail A');
    expect((row.content_text as string) ?? '').toContain('surface this paragraph');
    expect(row.error_message).toBeNull();
  });

  it('marks failed and records error when scraping cannot extract', async () => {
    // Preserve the original fetch so non-mocked requests pass through.
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith('https://test-')) {
          return new Response('<html></html>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          });
        }
        return realFetch(input, init);
      }),
    );
    await runPipeline({ itemId, userId: parseUserId(userId) }, FAILING_CONVERTER);
    const row = await readItem();
    expect(row.process_status).toBe(ProcessStatus.Failed);
    expect(row.error_message).toMatch(/conversion|extract/i);
  });

  it('marks failed when Gemini returns malformed JSON', async () => {
    // Preserve the original fetch so non-mocked requests pass through.
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('generativelanguage')) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: 'not json' }] } }],
            }),
            { status: 200 },
          );
        }
        if (url.startsWith('https://test-')) {
          return new Response(SAMPLE_HTML, {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          });
        }
        return realFetch(input, init);
      }),
    );
    await runPipeline({ itemId, userId: parseUserId(userId) }, SAMPLE_CONVERTER);
    const row = await readItem();
    expect(row.process_status).toBe(ProcessStatus.Failed);
    expect((row.error_message as string) ?? '').toMatch(/json|gemini/i);
  });
});
