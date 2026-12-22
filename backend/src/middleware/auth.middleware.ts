import { Request, Response, NextFunction } from 'express';
import { db, UserAccount } from '../services/database';
import { TokenVerificationError, verifyAccessToken } from '../services/token-verifier';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    name: string;
  };
}

function extractBearerToken(authorizationHeader: string | undefined): string | null {
  const match = authorizationHeader?.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export const authenticateToken = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const token = extractBearerToken(req.headers['authorization']);

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const identity = await verifyAccessToken(token);
    req.user = {
      id: identity.id,
      email: identity.email,
      name: identity.name,
    };
  } catch (error) {
    if (error instanceof TokenVerificationError) {
      if (error.reason === 'unavailable') {
        console.error('Token verification unavailable:', error.message);
        return res.status(503).json({ error: 'Authentication service temporarily unavailable' });
      }
      const message = error.reason === 'expired'
        ? 'Authentication token has expired'
        : 'Invalid authentication token';
      return res.status(401).json({ error: message });
    }
    console.error('Unexpected token verification error:', error);
    return res.status(401).json({ error: 'Invalid authentication token' });
  }

  await ensureUserExists(req.user);
  return next();
};

async function ensureUserExists(user: { id: string; email: string; name: string }) {
  try {
    const existing = await db.findUserById(user.id);
    if (!existing) {
      const newUser: UserAccount = {
        id: user.id,
        name: user.name,
        email: user.email,
        dob: '1995-01-01',
        gender: 'Unspecified',
        bloodGroup: 'Not set',
        phone: '+91 00000 00000',
        height: '170 cm',
        weight: '65 kg',
        allergies: [],
        conditions: [],
        emergencyContact: {
          name: 'Emergency Contact',
          relation: 'Family',
          phone: '+91 00000 00000'
        },
        passwordHash: ''
      };
      await db.createUser(newUser);
    }
  } catch (err) {
    console.error('ensureUserExists error:', err);
  }
}
