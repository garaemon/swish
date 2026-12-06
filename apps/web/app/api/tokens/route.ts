/**
 * GET  /api/tokens         List the auth user's personal access tokens.
 * POST /api/tokens         Issue a new PAT; the raw JWT is returned exactly once.
 * Both endpoints accept cookie or `Authorization: Bearer <PAT>`.
 */
import { UnauthorizedError, requireUser } from '@/lib/auth/guard';
import { issuePat } from '@/lib/auth/pat';
import { toTokenSummaryDto } from '@/lib/http/dto';
import { createRepositoriesForUser } from '@/lib/repositories';
import { TokenCreateSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { personalAccessTokens } = await createRepositoriesForUser(user);
    const tokens = await personalAccessTokens.listTokens(user.userId);
    return Response.json({ tokens: tokens.map(toTokenSummaryDto) });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return err.response;
    }
    throw err;
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const raw = (await request.json().catch(() => null)) as unknown;
    const parsed = TokenCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        { error: 'invalid_body', issues: parsed.error.issues },
        { status: 400 },
      );
    }
    const { personalAccessTokens } = await createRepositoriesForUser(user);
    const issued = await issuePat({
      userId: user.userId,
      name: parsed.data.name,
      expiresInDays: parsed.data.expiresInDays,
      tokenRepository: personalAccessTokens,
    });
    return Response.json(issued, { status: 201 });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return err.response;
    }
    throw err;
  }
}
