/**
 * PUT /api/items/[id]/read
 * Marks an item as read (archives it). 404 when the id is unknown or
 * belongs to another user — symmetric to keep cross-tenant existence
 * undetectable. Authenticated via cookie or `Authorization: Bearer <PAT>`.
 */
import { UnauthorizedError, requireUser } from '@/lib/auth/guard';
import { createRepositoriesForUser } from '@/lib/repositories';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> }

export async function PUT(request: Request, context: Context): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    if (!id) {
      return Response.json({ error: 'missing id' }, { status: 400 });
    }
    const { items } = await createRepositoriesForUser(user);
    const outcome = await items.markItemRead(user.userId, id);
    if (outcome === 'not_found') {
      return Response.json({ error: 'not_found' }, { status: 404 });
    }
    return Response.json({ id, isRead: true });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return err.response;
    }
    throw err;
  }
}
