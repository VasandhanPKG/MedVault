import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { db, emptyHealthDetails, isAcceptedBloodGroup, UserAccount } from '../services/database';
import { signAppToken } from '../services/token-verifier';
import { v4 as uuidv4 } from 'uuid';

// Compared against when the email is unknown, so a failed login takes the
// same time whether or not the account exists (prevents user enumeration).
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10);

const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

async function verifyPassword(password: string, passwordHash: string | undefined): Promise<boolean> {
  // Accounts without a usable local hash (e.g. Supabase/Google sign-ins) cannot use password login.
  if (!passwordHash || !BCRYPT_HASH_PATTERN.test(passwordHash)) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    return false;
  }
  return bcrypt.compare(password, passwordHash).catch(() => false);
}

export const register = async (req: Request, res: Response) => {
  try {
    const { name, email, password, dob, gender, bloodGroup, phone } = req.body;

    if (!email || !password || !name) {
      return res.status(400).json({ error: 'Name, email, and password are required' });
    }

    if (dob) {
      const dobDate = new Date(dob);
      const now = new Date();
      if (isNaN(dobDate.getTime())) {
        return res.status(400).json({ error: 'Invalid Date of Birth format.' });
      }
      // Compare dates (setting time to end of current day for timezone margin)
      if (dobDate > now) {
        return res.status(400).json({ error: 'Date of birth cannot be in the future. Please select a valid date.' });
      }
    }

    if (bloodGroup && !isAcceptedBloodGroup(bloodGroup)) {
      return res.status(400).json({ error: 'Please choose a valid blood group.' });
    }

    const existingUser = await db.findUserByEmail(email);
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const blankDetails = emptyHealthDetails();
    const newUser: UserAccount = {
      ...blankDetails,
      id: `usr-${uuidv4().substring(0, 8)}`,
      name,
      email,
      passwordHash,
      dob: dob || blankDetails.dob,
      gender: gender || blankDetails.gender,
      bloodGroup: bloodGroup || blankDetails.bloodGroup,
      phone: phone || blankDetails.phone
    };

    await db.createUser(newUser);

    const token = signAppToken(newUser);

    const { passwordHash: _, ...userWithoutPassword } = newUser;
    return res.status(201).json({
      message: 'User registered successfully',
      token,
      user: userWithoutPassword
    });
  } catch (error) {
    console.error('Registration error:', error);
    return res.status(500).json({ error: 'Internal server error during registration' });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await db.findUserByEmail(email);
    const isMatch = await verifyPassword(password, user?.passwordHash);

    if (!user || !isMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = signAppToken(user);

    const { passwordHash: _, ...userWithoutPassword } = user;
    return res.json({
      message: 'Login successful',
      token,
      user: userWithoutPassword
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Internal server error during login' });
  }
};

export const getMe = async (req: any, res: Response) => {
  try {
    const userId = req.user!.id;
    const user = await db.findUserById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User profile not found' });
    }
    const { passwordHash: _, ...userWithoutPassword } = user;
    return res.json(userWithoutPassword);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to retrieve profile' });
  }
};

const MIN_PASSWORD_LENGTH = 8;

export const changePassword = async (req: any, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new password are required.' });
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > 128) {
      return res.status(400).json({ error: `New password must be ${MIN_PASSWORD_LENGTH}-128 characters long.` });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: 'New password must be different from the current password.' });
    }

    const user = await db.findUserById(req.user!.id);
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    if (!user.passwordHash || !BCRYPT_HASH_PATTERN.test(user.passwordHash)) {
      return res.status(400).json({ error: 'This account signs in through Supabase/Google and has no MedVault password to change.' });
    }
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    const saved = await db.updatePasswordHash(user.id, newHash);
    if (!saved) {
      return res.status(500).json({ error: 'Could not save the new password.' });
    }
    return res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    return res.status(500).json({ error: 'Failed to change password' });
  }
};
