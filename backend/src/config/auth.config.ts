/**
 * Central authentication configuration.
 *
 * Values are read lazily from process.env so that dotenv has loaded them,
 * and the server refuses to start when the signing secret is missing or weak
 * (see assertAuthConfig, called from server.ts at startup).
 */

/** `iss` claim of access tokens issued by this API (POST /api/auth/login|register). */
export const APP_TOKEN_ISSUER = 'medvault-api';

/** `aud` claim of access tokens issued by this API. */
export const APP_TOKEN_AUDIENCE = 'medvault-app';

/** Lifetime of access tokens issued by this API. */
export const APP_TOKEN_TTL = '7d';

/** Audience Supabase Auth puts on access tokens of signed-in users. */
export const SUPABASE_USER_AUDIENCE = 'authenticated';

const MIN_JWT_SECRET_LENGTH = 32;

export class AuthConfigError extends Error {}

/** Secret used to sign and verify MedVault API access tokens (HS256). */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new AuthConfigError(
      'JWT_SECRET is not set. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64\'))"'
    );
  }
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new AuthConfigError(`JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`);
  }
  return secret;
}

export interface SupabaseAuthConfig {
  /** Expected `iss` claim, e.g. https://<ref>.supabase.co/auth/v1 */
  issuer: string;
  /** JWKS endpoint publishing the project's asymmetric signing keys. */
  jwksUrl: string;
  /** Optional legacy HS256 JWT secret (Supabase dashboard > Settings > JWT Keys > Legacy JWT secret). */
  legacyJwtSecret?: string;
}

/**
 * Supabase token verification settings, or null when Supabase is not configured.
 * Without them, Supabase-issued tokens are rejected.
 */
export function getSupabaseAuthConfig(): SupabaseAuthConfig | null {
  const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  if (!supabaseUrl) {
    return null;
  }
  const issuer = `${supabaseUrl}/auth/v1`;
  return {
    issuer,
    jwksUrl: process.env.SUPABASE_JWKS_URL?.trim() || `${issuer}/.well-known/jwks.json`,
    legacyJwtSecret: process.env.SUPABASE_JWT_SECRET?.trim() || undefined,
  };
}

/** Validate auth settings at startup; throws AuthConfigError when unusable. */
export function assertAuthConfig(): void {
  getJwtSecret();
  const supabaseAuth = getSupabaseAuthConfig();
  if (supabaseAuth) {
    const legacyMode = supabaseAuth.legacyJwtSecret
      ? 'local verification with SUPABASE_JWT_SECRET'
      : 'verification via the Supabase Auth server';
    console.log(`🔐 Supabase tokens: signing keys from ${supabaseAuth.jwksUrl}; legacy HS256 tokens use ${legacyMode}.`);
  } else {
    console.warn('⚠️ SUPABASE_URL is not set; only MedVault API tokens will be accepted.');
  }
}
