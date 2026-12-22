import { Response } from 'express';
import { db } from '../services/database';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { geminiService } from '../services/gemini.service';
import { assessRisk } from '../services/risk-engine.service';
import { answerFromVault } from '../services/vault-assistant.service';

export const askAssistant = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const question = req.body.question || req.body.message || req.body.prompt;

  if (!question || typeof question !== 'string' || question.trim().length === 0) {
    return res.status(400).json({ error: 'Question or message is required' });
  }

  const user = await db.findUserById(userId);
  const records = await db.getRecords(userId);
  const vitals = await db.getVitals(userId);
  const conditions = await db.getConditions(userId);
  const lowerQ = question.toLowerCase();

  // Try live Gemini generative model first
  try {
    const liveResult = await geminiService.answerAssistantQuestion(question.trim(), {
      name: user?.name || 'Patient',
      bloodGroup: user?.bloodGroup,
      allergies: user?.allergies || [],
      conditions: (conditions || []).map(c => c.title) || user?.conditions || [],
      records: records || [],
      vitals: vitals || []
    });

    if (liveResult && liveResult.answer && liveResult.answer.length > 0) {
      return res.json({
        question: question.trim(),
        answer: liveResult.answer,
        sources: liveResult.sources,
        timestamp: new Date().toISOString()
      });
    }
  } catch (e) {
    console.warn('Gemini Assistant live query fallback:', e);
  }

  const vaccinations = await db.getVaccinations(userId);
  const offline = answerFromVault(question.trim(), {
    profile: user,
    records: records || [],
    vitals: vitals || [],
    conditions: conditions || [],
    vaccinations: vaccinations || [],
  });

  return res.json({
    question: question.trim(),
    answer: offline.answer,
    sources: offline.sources,
    mode: 'vault',
    timestamp: new Date().toISOString()
  });
};

export const getRiskAnalysis = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const [profile, records, vitals, conditions] = await Promise.all([
      db.findUserById(userId),
      db.getRecords(userId),
      db.getVitals(userId),
      db.getConditions(userId),
    ]);
    const assessment = assessRisk({
      profile,
      records: records || [],
      vitals: vitals || [],
      conditions: conditions || [],
    });
    return res.json({
      patientId: userId,
      patientName: profile?.name || 'Patient',
      ...assessment,
    });
  } catch (error) {
    console.error('Risk analysis error:', error);
    return res.status(500).json({ error: 'Failed to compute risk assessment' });
  }
};
