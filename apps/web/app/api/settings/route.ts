/**
 * GET /api/settings   Returns the auth user's AI settings + hasApiKey
 *                     boolean. The encrypted_api_key is never returned;
 *                     only its presence is signalled.
 * PUT /api/settings   Partial update. apiKey is AES-256-GCM encrypted
 *                     before being stored. Creates the settings record
 *                     when the user has none yet.
 * Authenticated via cookie or `Authorization: Bearer <PAT>`.
 */
import { UnauthorizedError, requireUser } from '@/lib/auth/guard';
import { encryptString } from '@/lib/crypto/aes';
import { toAiSettingsDto } from '@/lib/http/dto';
import { createRepositoriesForUser } from '@/lib/repositories';
import type { UserSettingsUpdate } from '@/lib/repositories/user-settings';
import { SettingsUpdateSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { userSettings } = await createRepositoriesForUser(user);
    const settings = await userSettings.loadSettings(user.userId);
    return Response.json(toAiSettingsDto(settings));
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return err.response;
    }
    throw err;
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const raw = (await request.json().catch(() => null)) as unknown;
    const parsed = SettingsUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        { error: 'invalid_body', issues: parsed.error.issues },
        { status: 400 },
      );
    }
    const { apiKey, ...plainFields } = parsed.data;
    const update: UserSettingsUpdate = {
      ...plainFields,
      ...(apiKey !== undefined && { encryptedApiKey: encryptString(apiKey) }),
    };
    if (Object.keys(update).length === 0) {
      // No-op PUT (all fields omitted). Skip the DB round-trip; the
      // updated:0 response shape lets clients distinguish a real save.
      return Response.json({ ok: true, updated: 0 });
    }
    const { userSettings } = await createRepositoriesForUser(user);
    await userSettings.saveSettings(user.userId, update);
    return Response.json({ ok: true, updated: Object.keys(update).length });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return err.response;
    }
    throw err;
  }
}
