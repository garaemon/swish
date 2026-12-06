/**
 * DELETE /api/tokens/[id]
 * Revokes a PAT belonging to the auth user. 404 when the id is unknown
 * or belongs to another user. Subsequent uses of the revoked JWT fail
 * verification (verifyPat looks up the row by jti). Authenticated via
 * cookie or `Authorization: Bearer <PAT>`.
 */
import { UnauthorizedError, requireUser } from '@/lib/auth/guard';
import { createRepositoriesForUser } from '@/lib/repositories';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> }

export async function DELETE(request: Request, context: Context): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    if (!id) {
      return Response.json({ error: 'missing id' }, { status: 400 });
    }
    const { personalAccessTokens } = await createRepositoriesForUser(user);
    const outcome = await personalAccessTokens.deleteToken(user.userId, id);
    switch (outcome) {
      case 'deleted':
        return Response.json({ ok: true });
      case 'not_found':
        return Response.json({ error: 'not_found' }, { status: 404 });
      default: {
        const unreachable: never = outcome;
        throw new Error(`unknown delete outcome: ${String(unreachable)}`);
      }
    }
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return err.response;
    }
    throw err;
  }
}
