/**
 * POST /api/items/[id]/retry
 * Resets the item's process_status back to pending, clears any prior
 * error_message, and re-schedules the pipeline via after(). 404 when the
 * id is unknown or belongs to another user. Authenticated via cookie or
 * `Authorization: Bearer <PAT>`.
 */
import { after } from 'next/server';
import { UnauthorizedError, requireUser } from '@/lib/auth/guard';
import { runPipeline } from '@/lib/pipeline/run';
import { createRepositoriesForUser } from '@/lib/repositories';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    if (!id) {
      return Response.json({ error: 'missing id' }, { status: 400 });
    }
    const { items } = await createRepositoriesForUser(user);
    // Returning 404 rather than 403 for another user's item avoids leaking
    // that the id exists.
    const outcome = await items.requeueItem(user.userId, id);
    if (outcome === 'not_found') {
      return Response.json({ error: 'not_found' }, { status: 404 });
    }
    after(async () => {
      try {
        await runPipeline({ itemId: id, userId: user.userId });
      } catch (cause) {
        console.error('retry runPipeline crashed for item', id, cause);
      }
    });
    return Response.json({ id, status: 'pending' });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return err.response;
    }
    throw err;
  }
}
