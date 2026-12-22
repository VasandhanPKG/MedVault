import { Response } from 'express';
import { db, isAcceptedBloodGroup, PatientProfile, UserAccount } from '../services/database';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

const TEXT_FIELDS = ['name', 'dob', 'gender', 'bloodGroup', 'phone', 'height', 'weight'] as const;

function withoutSecrets(user: UserAccount) {
  const { passwordHash: _passwordHash, ...profile } = user;
  return profile;
}

function cleanStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.trim())
    .filter(Boolean)
    .slice(0, 50);
}

export const getProfile = async (req: AuthenticatedRequest, res: Response) => {
  const user = await db.findUserById(req.user!.id);
  if (!user) {
    return res.status(404).json({ error: 'Patient profile not found' });
  }
  return res.json(withoutSecrets(user));
};

export const updateProfile = async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body || {};
  const updates: Partial<PatientProfile> = {};

  // Only profile fields can be edited; id, email and password are never taken from this body.
  for (const field of TEXT_FIELDS) {
    if (typeof body[field] === 'string') {
      updates[field] = body[field].trim().slice(0, 200);
    }
  }
  if (updates.name !== undefined && !updates.name) {
    return res.status(400).json({ error: 'Name cannot be empty.' });
  }
  if (updates.dob) {
    const dob = new Date(updates.dob);
    if (isNaN(dob.getTime()) || dob > new Date()) {
      return res.status(400).json({ error: 'Date of birth must be a valid date in the past.' });
    }
  }
  if (updates.bloodGroup && !isAcceptedBloodGroup(updates.bloodGroup)) {
    return res.status(400).json({ error: 'Please choose a valid blood group.' });
  }
  const allergies = cleanStringList(body.allergies);
  if (allergies) updates.allergies = allergies;
  const conditions = cleanStringList(body.conditions);
  if (conditions) updates.conditions = conditions;
  if (body.emergencyContact && typeof body.emergencyContact === 'object') {
    updates.emergencyContact = {
      name: String(body.emergencyContact.name || '').trim().slice(0, 120),
      relation: String(body.emergencyContact.relation || '').trim().slice(0, 60),
      phone: String(body.emergencyContact.phone || '').trim().slice(0, 40),
    };
  }
  if (typeof body.isProfileComplete === 'boolean') {
    updates.isProfileComplete = body.isProfileComplete;
  }

  const updatedProfile = await db.updateUser(req.user!.id, updates);
  if (!updatedProfile) {
    return res.status(404).json({ error: 'Patient profile not found' });
  }
  return res.json({ message: 'Profile updated successfully', profile: withoutSecrets(updatedProfile) });
};
