import { Response } from 'express';
import { db, VitalRecord } from '../services/database';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { v4 as uuidv4 } from 'uuid';

// Plausible physiological limits; values outside are almost certainly typos.
const VITAL_LIMITS = {
  systolic: { min: 60, max: 260, label: 'Systolic blood pressure (mmHg)' },
  diastolic: { min: 30, max: 160, label: 'Diastolic blood pressure (mmHg)' },
  heartRate: { min: 25, max: 250, label: 'Heart rate (bpm)' },
  bloodGlucose: { min: 20, max: 800, label: 'Blood glucose (mg/dL)' },
  weightKg: { min: 2, max: 350, label: 'Weight (kg)' },
} as const;

type VitalField = keyof typeof VITAL_LIMITS;

export const getVitals = async (req: AuthenticatedRequest, res: Response) => {
  const vitals = await db.getVitals(req.user!.id);
  return res.json(vitals);
};

export const addVital = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const errors: string[] = [];
  const values = {} as Record<VitalField, number>;

  for (const [field, limits] of Object.entries(VITAL_LIMITS) as Array<[VitalField, typeof VITAL_LIMITS[VitalField]]>) {
    const value = Number(req.body?.[field]);
    if (req.body?.[field] === undefined || req.body?.[field] === '' || !Number.isFinite(value)) {
      errors.push(`${limits.label} is required.`);
    } else if (value < limits.min || value > limits.max) {
      errors.push(`${limits.label} must be between ${limits.min} and ${limits.max}.`);
    } else {
      values[field] = field === 'weightKg' ? Math.round(value * 10) / 10 : Math.round(value);
    }
  }
  if (!errors.length && values.diastolic >= values.systolic) {
    errors.push('Diastolic pressure must be lower than systolic pressure.');
  }

  const today = new Date().toISOString().split('T')[0];
  const date = typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date) ? req.body.date : today;
  if (date > today) {
    errors.push('Measurement date cannot be in the future.');
  }

  if (errors.length) {
    return res.status(400).json({ error: errors.join(' '), errors });
  }

  const newVital: VitalRecord = {
    id: `v-${uuidv4().substring(0, 8)}`,
    userId,
    date,
    ...values,
  };

  await db.addVital(newVital);
  return res.status(201).json({ message: 'Vitals logged successfully', vital: newVital });
};
