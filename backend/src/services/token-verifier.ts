import crypto from 'crypto';
import jwt, { JwtPayload } from 'jsonwebtoken';
import {
  APP_TOKEN_AUDIENCE,
  APP_TOKEN_ISSUER,
  APP_TOKEN_TTL,
  SUPABASE_USER_AUDIENCE,
  SupabaseAuthConfig,
  getJwtSecret,
  getSupabaseAuthConfig,
} from '../config/auth.config';
import { supabase } from './supabase';

export interface VerifiedIdentity {
  id: string;
  email: string;
  name: string;
  provider: 'medvault' | 'supabase';
}

export type TokenFailureReason = 'malformed' | 'expired' | 'invalid' | 'unavailable';

export class TokenVerificationError extends Error {
  constructor(public readonly reason: TokenFailureReason, message: string) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// MedVault API tokens (issued by /api/auth/login and /api/auth/register)
// ---------------------------------------------------------------------------

export function signAppToken(user: { id: string; email: string; name: string }): string {
  return jwt.sign(
    { email: user.email, name: user.name },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      subject: user.id,
      issuer: APP_TOKEN_ISSUER,
      audience: APP_TOKEN_AUDIENCE,
      expiresIn: APP_TOKEN_TTL,
    }
  );
}

function verifyAppToken(token: string): VerifiedIdentity {
  const payload = verifySignature(token, getJwtSecret(), {
    algorithms: ['HS256'],
    issuer: APP_TOKEN_ISSUER,
    audience: APP_TOKEN_AUDIENCE,
  });
  return identityFromClaims(payload, 'medvault');
}

// ---------------------------------------------------------------------------
// Supabase Auth tokens (frontend signs in through supabase.auth)
// ---------------------------------------------------------------------------

const ASYMMETRIC_ALGORITHMS = new Set(['ES256', 'RS256']);
const JWKS_CACHE_TTL_MS = 10 * 60 * 1000;
const JWKS_MIN_REFRESH_INTERVAL_MS = 30 * 1000;
const JWKS_FETCH_TIMEOUT_MS = 5000;

interface SigningKey {
  key: crypto.KeyObject;
  alg?: string;
}

let jwksCache: { url: string; keys: Map<string, SigningKey>; fetchedAt: number } | null = null;
let jwksRefresh: Promise<void> | null = null;
let lastJwksRefreshAt = 0;

async function refreshJwks(jwksUrl: string): Promise<void> {
  if (!jwksRefresh) {
    lastJwksRefreshAt = Date.now();
    jwksRefresh = (async () => {
      const response = await fetch(jwksUrl, { signal: AbortSignal.timeout(JWKS_FETCH_TIMEOUT_MS) });
      if (!response.ok) {
        throw new Error(`JWKS request failed with HTTP ${response.status}`);
      }
      const body = (await response.json()) as { keys?: Array<crypto.JsonWebKey & { kid?: string; alg?: string }> };
      const keys = new Map<string, SigningKey>();
      for (const jwk of body.keys || []) {
        if (!jwk.kid) {
          continue;
        }
        try {
          keys.set(jwk.kid, { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), alg: jwk.alg });
        } catch (error) {
          console.warn(`Skipping unusable JWKS key ${jwk.kid}:`, error);
        }
      }
      jwksCache = { url: jwksUrl, keys, fetchedAt: Date.now() };
    })().finally(() => {
      jwksRefresh = null;
    });
  }
  return jwksRefresh;
}

async function getSupabaseSigningKey(kid: string, alg: string, jwksUrl: string): Promise<crypto.KeyObject> {
  const cacheIsFresh = jwksCache !== null
    && jwksCache.url === jwksUrl
    && Date.now() - jwksCache.fetchedAt < JWKS_CACHE_TTL_MS;
  const knownKey = cacheIsFresh ? jwksCache?.keys.get(kid) : undefined;

  // Refresh when the cache is stale, or when an unknown kid appears (key rotation),
  // throttled so that forged kids cannot hammer the JWKS endpoint.
  if (!knownKey && (!cacheIsFresh || Date.now() - lastJwksRefreshAt > JWKS_MIN_REFRESH_INTERVAL_MS)) {
    try {
      await refreshJwks(jwksUrl);
    } catch (error) {
      console.error('Could not fetch Supabase JWKS:', error);
      if (!jwksCache || jwksCache.url !== jwksUrl) {
        throw new TokenVerificationError('unavailable', 'Signing keys are unavailable');
      }
    }
  }

  const signingKey = jwksCache?.url === jwksUrl ? jwksCache.keys.get(kid) : undefined;
  if (!signingKey) {
    throw new TokenVerificationError('invalid', 'Unknown signing key');
  }
  if (signingKey.alg && signingKey.alg !== alg) {
    throw new TokenVerificationError('invalid', 'Signing key algorithm mismatch');
  }
  return signingKey.key;
}

async function verifySupabaseToken(
  token: string,
  header: jwt.JwtHeader,
  config: SupabaseAuthConfig
): Promise<VerifiedIdentity> {
  const verifyOptions = { issuer: config.issuer, audience: SUPABASE_USER_AUDIENCE };

  if (ASYMMETRIC_ALGORITHMS.has(header.alg)) {
    if (!header.kid) {
      throw new TokenVerificationError('invalid', 'Token has no key id');
    }
    const publicKey = await getSupabaseSigningKey(header.kid, header.alg, config.jwksUrl);
    const payload = verifySignature(token, publicKey, {
      ...verifyOptions,
      algorithms: [header.alg as jwt.Algorithm],
    });
    return supabaseIdentity(payload);
  }

  if (header.alg === 'HS256') {
    if (config.legacyJwtSecret) {
      const payload = verifySignature(token, config.legacyJwtSecret, { ...verifyOptions, algorithms: ['HS256'] });
      return supabaseIdentity(payload);
    }
    return verifyWithSupabaseAuthServer(token);
  }

  throw new TokenVerificationError('invalid', `Unsupported token algorithm ${header.alg}`);
}

/** Legacy HS256 tokens without a local secret: ask Supabase Auth to validate the token. */
async function verifyWithSupabaseAuthServer(token: string): Promise<VerifiedIdentity> {
  if (!supabase) {
    throw new TokenVerificationError('unavailable', 'Supabase is not configured');
  }
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    const expired = /expired/i.test(error?.message || '');
    throw new TokenVerificationError(expired ? 'expired' : 'invalid', error?.message || 'User not found');
  }
  const metadata = data.user.user_metadata || {};
  return buildIdentity(data.user.id, data.user.email, metadata.name || metadata.full_name, 'supabase');
}

function supabaseIdentity(payload: JwtPayload): VerifiedIdentity {
  // Rejects anon / service_role keys, which are JWTs from the same issuer.
  if (payload.role !== 'authenticated') {
    throw new TokenVerificationError('invalid', 'Token is not a signed-in user session');
  }
  return identityFromClaims(payload, 'supabase');
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function verifySignature(token: string, key: jwt.Secret, options: jwt.VerifyOptions): JwtPayload {
  try {
    const payload = jwt.verify(token, key, options);
    if (typeof payload === 'string') {
      throw new TokenVerificationError('malformed', 'Token payload is not a JSON object');
    }
    return payload;
  } catch (error) {
    if (error instanceof TokenVerificationError) {
      throw error;
    }
    if (error instanceof jwt.TokenExpiredError) {
      throw new TokenVerificationError('expired', 'Token has expired');
    }
    throw new TokenVerificationError('invalid', (error as Error).message);
  }
}

function identityFromClaims(payload: JwtPayload, provider: VerifiedIdentity['provider']): VerifiedIdentity {
  const metadata = (payload.user_metadata || {}) as Record<string, unknown>;
  const name = payload.name || metadata.name || metadata.full_name;
  return buildIdentity(payload.sub, payload.email, typeof name === 'string' ? name : undefined, provider);
}

function buildIdentity(
  subject: string | undefined,
  email: unknown,
  name: string | undefined,
  provider: VerifiedIdentity['provider']
): VerifiedIdentity {
  if (!subject) {
    throw new TokenVerificationError('invalid', 'Token has no subject');
  }
  const emailAddress = typeof email === 'string' ? email : '';
  return {
    id: subject,
    email: emailAddress,
    name: name?.trim() || emailAddress.split('@')[0] || 'Patient',
    provider,
  };
}

/**
 * Verify an access token issued by this API or by Supabase Auth.
 * The unverified `iss` claim only selects the verifier; every path checks
 * the signature, algorithm, issuer, audience and expiry.
 */
export async function verifyAccessToken(token: string): Promise<VerifiedIdentity> {
  const decoded = jwt.decode(token, { complete: true });
  if (!decoded || typeof decoded.payload === 'string') {
    throw new TokenVerificationError('malformed', 'Token is not a JWT');
  }

  const issuer = decoded.payload.iss;
  if (issuer === APP_TOKEN_ISSUER) {
    return verifyAppToken(token);
  }

  const supabaseConfig = getSupabaseAuthConfig();
  if (supabaseConfig && issuer === supabaseConfig.issuer) {
    return verifySupabaseToken(token, decoded.header, supabaseConfig);
  }

  throw new TokenVerificationError('invalid', 'Unrecognised token issuer');
}
