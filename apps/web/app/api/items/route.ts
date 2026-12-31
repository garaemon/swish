/**
 * GET /api/items?limit&is_read=true|false
 *
 * Returns the auth user's items, newest first. Authenticated via cookie or
 * `Authorization: Bearer <PAT>`. Response items use the shared
 * @swish/shared ItemSummaryDto shape so the CLI / future clients share the
 * contract.
 */
import { UnauthorizedError, requireUser } from '@/lib/auth/guard';
import { toItemSummaryDto } from '@/lib/http/dto';
import { createRepositoriesForUser } from '@/lib/repositories';
import type { ReadStateFilter } from '@/lib/repositories/items';

export const runtime = 'nodejs';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/**
 * Parses ?limit=N into [1, MAX_LIMIT], falling back to DEFAULT_LIMIT for
 * missing or non-finite values. Truncates fractional input.
 */
function parseLimit(value: string | null): number {
  const parsed = value ? Number(value) : DEFAULT_LIMIT;
  if (!Number.isFinite(parsed)) {
    return DEFAULT_LIMIT;
  }
  return Math.min(Math.max(Math.trunc(parsed), 1), MAX_LIMIT);
}

function parseReadState(value: string | null): ReadStateFilter {
  if (value === 'true') {
    return 'read';
  }
  if (value === 'false') {
    return 'unread';
  }
  return 'any';
}

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const url = new URL(request.url);
    const limit = parseLimit(url.searchParams.get('limit'));
    const readState = parseReadState(url.searchParams.get('is_read'));
    const { items } = await createRepositoriesForUser(user);
    const storedItems = await items.listItems(user.userId, { limit, readState });
    return Response.json({ items: storedItems.map(toItemSummaryDto) });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return err.response;
    }
    throw err;
  }
}
