import { SignJWT, jwtVerify } from 'jose';
import { getServerEnv } from '@/lib/env';
import type { PersonalAccessTokenRepository } from '@/lib/repositories/personal-access-tokens';
import { parseUserId, type UserId } from '@/lib/auth/user-id';

const JWT_ALG = 'HS256';
const JWT_ISSUER = 'swish';

/**
 * Payload of the JWT we issue as a PAT. Every field is a JWT registered
 * claim defined by RFC 7519, so the names are standard rather than
 * app-specific.
 */
export type PatClaims = {
  /** Subject: the owning user id, matched against personal_access_tokens.user_id. */
  sub: string
  /** JWT ID: equals the personal_access_tokens row id; revoking deletes that row. */
  jti: string
  /** Issued At: token creation time, in UNIX seconds. */
  iat: number
  /** Expiration Time: token expiry, in UNIX seconds; verified on every request. */
  exp: number
}

/** What issuePat needs to store and sign a new token. */
export type IssuePatInput = {
  userId: UserId
  name: string
  expiresInDays: number
  tokenRepository: PersonalAccessTokenRepository
}

/** The owner and the stored id of a PAT that passed verifyPat. */
export type VerifiedPat = {
  userId: UserId
  tokenId: string
}

export type IssuePatResult = {
  token: string
  id: string
  expiresAt: string
}

function loadJwtSecret(): Uint8Array {
  return new TextEncoder().encode(getServerEnv().JWT_SECRET);
}

/**
 * Issues a PAT bound to a fresh row in personal_access_tokens. The raw JWT
 * is returned exactly once; only the row id (= jti) is persisted.
 *
 * TODO: if SignJWT throws after the insert, the row stays in
 * personal_access_tokens without ever being handed to the caller (orphan).
 * Acceptable for a PoC because the failure surface is tiny (loadJwtSecret
 * is already validated). To eliminate it cleanly we would generate the
 * jti client-side, sign first, then insert.
 */
export async function issuePat(input: IssuePatInput): Promise<IssuePatResult> {
  const expiresAt = new Date(
    Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000,
  );
  const tokenId = await input.tokenRepository.insertToken({
    userId: input.userId,
    name: input.name,
    expiresAt,
  });
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: JWT_ALG })
    .setSubject(input.userId)
    .setJti(tokenId)
    .setIssuer(JWT_ISSUER)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(loadJwtSecret());
  return { token, id: tokenId, expiresAt: expiresAt.toISOString() };
}

function parseBearer(authHeader: string): string {
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    throw new Error('Authorization header must be `Bearer <token>`');
  }
  return match[1];
}

/**
 * Returns the owner of the PAT in a `Bearer <jwt>` header, and records the
 * use of the token.
 *
 * Throws when the header is malformed, the signature or the JWT expiry is
 * invalid, the stored token is gone (revoked), or its stored expiry passed.
 * A failure to record the use does not fail the verification; it only logs
 * a warning.
 */
export async function verifyPat(
  authHeader: string,
  tokenRepository: PersonalAccessTokenRepository,
): Promise<VerifiedPat> {
  const jwt = parseBearer(authHeader);
  const { payload } = await jwtVerify(jwt, loadJwtSecret(), {
    issuer: JWT_ISSUER,
    algorithms: [JWT_ALG],
  });
  if (typeof payload.sub !== 'string' || typeof payload.jti !== 'string') {
    throw new Error('PAT is missing sub or jti');
  }
  const stored = await tokenRepository.findToken(parseUserId(payload.sub), payload.jti);
  if (!stored) {
    throw new Error('PAT has been revoked');
  }
  if (stored.expiresAt && stored.expiresAt.getTime() < Date.now()) {
    throw new Error('PAT is expired');
  }
  try {
    await tokenRepository.recordTokenUse(stored.userId, stored.id, new Date());
  } catch (touchError) {
    // The PAT is still valid for this request; surface the lost audit trail.
    console.warn('failed to update last_used_at for pat', payload.jti, touchError);
  }
  return { userId: stored.userId, tokenId: stored.id };
}
