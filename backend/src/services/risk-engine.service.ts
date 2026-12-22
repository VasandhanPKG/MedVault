import { HealthCondition, MedicalRecord, PatientProfile, VitalRecord } from './database';

/**
 * Rule-based, explainable health risk overview.
 *
 * Every finding cites the record, vital reading or condition it came from.
 * Thresholds follow widely used adult screening cut-offs (ACC/AHA 2017 blood
 * pressure categories, ADA glucose/HbA1c criteria, WHO BMI classes, NCEP lipid
 * targets). This is informational triage, not a diagnosis.
 */

export type RiskLevel = 'normal' | 'borderline' | 'elevated' | 'high';

export interface RiskFinding {
  domain: string;
  level: RiskLevel;
  title: string;
  detail: string;
  source: string;
  date?: string;
}

export interface RiskAssessment {
  hasData: boolean;
  overallScore: number;
  healthScore: number | null;
  riskCategory: 'Unassessed' | 'Low' | 'Low to Moderate' | 'Moderate' | 'High';
  findings: RiskFinding[];
  domains: Array<{ domain: string; level: RiskLevel; points: number; findings: number }>;
  recommendations: string[];
  evidence: { records: number; biomarkers: number; vitals: number; conditions: number };
  latestVital: VitalRecord | null;
  generatedAt: string;
  method: string;
  disclaimer: string;
}

const LEVEL_POINTS: Record<RiskLevel, number> = { normal: 0, borderline: 6, elevated: 12, high: 20 };
const LEVEL_RANK: Record<RiskLevel, number> = { normal: 0, borderline: 1, elevated: 2, high: 3 };

const MARKER_DOMAINS: Array<{ domain: string; pattern: RegExp }> = [
  { domain: 'Metabolic', pattern: /hba1c|glucose|sugar|insulin/i },
  { domain: 'Cardiovascular', pattern: /cholesterol|ldl|hdl|triglycer|lipid|troponin|crp|blood\s*pressure/i },
  { domain: 'Kidney', pattern: /creatinine|urea|bun|egfr|uric/i },
  { domain: 'Liver', pattern: /sgpt|sgot|alt|ast|bilirubin|alkaline|ggt|albumin/i },
  { domain: 'Thyroid', pattern: /tsh|t3|t4|thyro/i },
  { domain: 'Nutritional', pattern: /vitamin|b12|ferritin|iron|folate|calcium/i },
  { domain: 'Hematology', pattern: /h(a)?emoglobin|\bhb\b|platelet|leucocyte|leukocyte|wbc|rbc|neutrophil|lymphocyte|monocyte|eosinophil|basophil|mcv|mch|hct|hematocrit|haematocrit|rdw|mpv|esr/i },
];

const CONDITION_POINTS: Record<string, RiskLevel> = { mild: 'borderline', moderate: 'elevated', severe: 'high' };

function markerDomain(name: string): string {
  return MARKER_DOMAINS.find(entry => entry.pattern.test(name))?.domain || 'Other Labs';
}

function markerLevel(status: string): RiskLevel {
  if (status === 'high' || status === 'low' || status === 'attention') return 'elevated';
  if (status === 'borderline') return 'borderline';
  return 'normal';
}

function parseHeightCm(height: string | undefined): number | null {
  if (!height) return null;
  const cm = height.match(/(\d+(?:\.\d+)?)\s*cm/i);
  if (cm) return parseFloat(cm[1]);
  const feetInches = height.match(/(\d)\s*(?:ft|')\s*(\d{1,2})?/i);
  if (feetInches) return parseInt(feetInches[1], 10) * 30.48 + (parseInt(feetInches[2] || '0', 10) * 2.54);
  const bare = parseFloat(height);
  return bare > 90 && bare < 250 ? bare : null;
}

function bloodPressureFinding(vital: VitalRecord): RiskFinding | null {
  const { systolic, diastolic } = vital;
  if (!systolic || !diastolic) return null;
  let level: RiskLevel = 'normal';
  let label = 'Normal';
  if (systolic >= 180 || diastolic >= 120) {
    level = 'high';
    label = 'Hypertensive crisis range: seek urgent medical care if accompanied by symptoms';
  } else if (systolic >= 140 || diastolic >= 90) {
    level = 'high';
    label = 'Stage 2 hypertension range';
  } else if (systolic >= 130 || diastolic >= 80) {
    level = 'elevated';
    label = 'Stage 1 hypertension range';
  } else if (systolic >= 120) {
    level = 'borderline';
    label = 'Elevated blood pressure';
  }
  return {
    domain: 'Cardiovascular',
    level,
    title: `Blood pressure ${systolic}/${diastolic} mmHg`,
    detail: `${label} (ACC/AHA categories; normal is below 120/80 mmHg).`,
    source: 'Logged vitals',
    date: vital.date,
  };
}

function glucoseFinding(vital: VitalRecord): RiskFinding | null {
  const glucose = vital.bloodGlucose;
  if (!glucose) return null;
  let level: RiskLevel = 'normal';
  let label = 'Within the fasting reference range (70-99 mg/dL)';
  if (glucose >= 126) {
    level = 'high';
    label = 'In the diabetes range for a fasting reading (126 mg/dL or higher); confirm with repeat testing';
  } else if (glucose >= 100) {
    level = 'elevated';
    label = 'In the prediabetes range for a fasting reading (100-125 mg/dL)';
  } else if (glucose < 70) {
    level = 'elevated';
    label = 'Below 70 mg/dL (low blood sugar)';
  }
  return {
    domain: 'Metabolic',
    level,
    title: `Blood glucose ${glucose} mg/dL`,
    detail: `${label}.`,
    source: 'Logged vitals',
    date: vital.date,
  };
}

function heartRateFinding(vital: VitalRecord): RiskFinding | null {
  const rate = vital.heartRate;
  if (!rate) return null;
  let level: RiskLevel = 'normal';
  let label = 'Within the typical resting range (60-100 bpm)';
  if (rate > 120 || rate < 40) {
    level = 'high';
    label = rate > 120 ? 'Markedly fast resting heart rate' : 'Markedly slow resting heart rate';
  } else if (rate > 100) {
    level = 'elevated';
    label = 'Resting heart rate above 100 bpm';
  } else if (rate < 50) {
    level = 'borderline';
    label = 'Resting heart rate below 50 bpm (can be normal in trained athletes)';
  }
  return {
    domain: 'Cardiovascular',
    level,
    title: `Resting heart rate ${rate} bpm`,
    detail: `${label}.`,
    source: 'Logged vitals',
    date: vital.date,
  };
}

function bmiFinding(vital: VitalRecord, profile: PatientProfile | null): RiskFinding | null {
  const heightCm = parseHeightCm(profile?.height);
  if (!vital.weightKg || !heightCm) return null;
  const bmi = vital.weightKg / Math.pow(heightCm / 100, 2);
  const rounded = Math.round(bmi * 10) / 10;
  let level: RiskLevel = 'normal';
  let label = 'Healthy weight range (18.5-24.9)';
  if (bmi >= 35) {
    level = 'high';
    label = 'Obesity class II or higher (35 or above)';
  } else if (bmi >= 30) {
    level = 'elevated';
    label = 'Obesity class I (30-34.9)';
  } else if (bmi >= 25) {
    level = 'borderline';
    label = 'Overweight range (25-29.9)';
  } else if (bmi < 18.5) {
    level = 'borderline';
    label = 'Underweight range (below 18.5)';
  }
  return {
    domain: 'Metabolic',
    level,
    title: `BMI ${rounded} (${vital.weightKg} kg, ${Math.round(heightCm)} cm)`,
    detail: `${label}, WHO adult classification.`,
    source: 'Logged weight and profile height',
    date: vital.date,
  };
}

function latestMarkers(records: MedicalRecord[]) {
  const byName = new Map<string, { marker: any; record: MedicalRecord }>();
  const sorted = [...records].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const record of sorted) {
    for (const marker of record.extractedMarkers || []) {
      if (!marker?.name || marker.value === undefined || isNaN(parseFloat(String(marker.value)))) {
        continue; // skip non-numeric entries such as interview answers
      }
      byName.set(String(marker.name).toLowerCase(), { marker, record });
    }
  }
  return [...byName.values()];
}

function buildRecommendations(findings: RiskFinding[], conditions: HealthCondition[]): string[] {
  const flagged = (domain: string, minLevel: RiskLevel = 'borderline') =>
    findings.some(f => f.domain === domain && LEVEL_RANK[f.level] >= LEVEL_RANK[minLevel]);
  const recommendations: string[] = [];

  if (findings.some(f => /Hypertensive crisis/.test(f.detail))) {
    recommendations.push('Your latest blood pressure is in the crisis range. Re-check it now and seek urgent care if you have chest pain, breathlessness, weakness or vision changes.');
  }
  if (flagged('Cardiovascular')) {
    recommendations.push('Re-check blood pressure on several days (seated, rested 5 minutes) and review the readings and any lipid results with your physician.');
  }
  if (flagged('Metabolic')) {
    recommendations.push('Discuss glucose/HbA1c and weight findings with your doctor; a repeat fasting glucose or HbA1c test confirms whether the reading is persistent.');
  }
  if (flagged('Hematology')) {
    recommendations.push('Ask your doctor to review the out-of-range blood count values in context, ideally against a repeat CBC.');
  }
  if (flagged('Kidney') || flagged('Liver')) {
    recommendations.push('Kidney or liver markers were outside the reference range; review them with your physician before starting new medicines or supplements.');
  }
  if (flagged('Thyroid')) {
    recommendations.push('Thyroid values were outside the reference range; a follow-up thyroid panel is usually advised.');
  }
  if (flagged('Nutritional')) {
    recommendations.push('Some vitamin or mineral levels were outside the reference range; ask whether supplementation or dietary change is appropriate.');
  }
  if (conditions.length > 0) {
    recommendations.push(`Keep follow-ups for your active condition(s): ${conditions.map(c => c.title).join(', ')}.`);
  }
  if (findings.length === 0 || recommendations.length === 0) {
    recommendations.push('No out-of-range values were found in your vault. Continue routine check-ups and keep logging vitals so trends can be tracked.');
  }
  recommendations.push('Keep allergies, medications and emergency contact details current so your emergency QR stays accurate.');
  return recommendations;
}

export function assessRisk(input: {
  profile: PatientProfile | null;
  records: MedicalRecord[];
  vitals: VitalRecord[];
  conditions: HealthCondition[];
}): RiskAssessment {
  const findings: RiskFinding[] = [];

  const markers = latestMarkers(input.records);
  for (const { marker, record } of markers) {
    const level = markerLevel(String(marker.status || 'normal'));
    if (level === 'normal') continue;
    const statusText = String(marker.status).toUpperCase();
    findings.push({
      domain: markerDomain(marker.name),
      level,
      title: `${marker.name}: ${marker.value} ${marker.unit || ''}`.trim(),
      detail: `${statusText} versus reference range ${marker.referenceRange || 'reported by the lab'}.`,
      source: record.name,
      date: record.date,
    });
  }

  const sortedVitals = [...input.vitals].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const latestVital = sortedVitals.length > 0 ? sortedVitals[sortedVitals.length - 1] : null;
  if (latestVital) {
    for (const finding of [
      bloodPressureFinding(latestVital),
      glucoseFinding(latestVital),
      heartRateFinding(latestVital),
      bmiFinding(latestVital, input.profile),
    ]) {
      if (finding && finding.level !== 'normal') findings.push(finding);
    }
  }

  const activeConditions = input.conditions.filter(c => c.isOngoing || c.status === 'active' || c.status === 'monitoring');
  for (const condition of activeConditions) {
    findings.push({
      domain: 'Active Conditions',
      level: CONDITION_POINTS[condition.severity] || 'borderline',
      title: condition.title,
      detail: `${condition.status} ${condition.severity} condition${condition.diagnosis ? `: ${condition.diagnosis}` : ''}.`,
      source: 'Health timeline',
      date: condition.startDate,
    });
  }

  // Score: the worst level per domain counts fully, further findings in the same domain add a little.
  const domainMap = new Map<string, { level: RiskLevel; points: number; findings: number }>();
  for (const finding of findings) {
    const entry = domainMap.get(finding.domain) || { level: 'normal' as RiskLevel, points: 0, findings: 0 };
    entry.findings += 1;
    if (LEVEL_RANK[finding.level] > LEVEL_RANK[entry.level]) entry.level = finding.level;
    domainMap.set(finding.domain, entry);
  }
  for (const entry of domainMap.values()) {
    entry.points = LEVEL_POINTS[entry.level] + Math.min(entry.findings - 1, 3) * 2;
  }

  const evidence = {
    records: input.records.length,
    biomarkers: markers.length,
    vitals: input.vitals.length,
    conditions: activeConditions.length,
  };
  const hasData = evidence.biomarkers > 0 || evidence.vitals > 0 || evidence.conditions > 0;
  const overallScore = hasData
    ? Math.min(100, [...domainMap.values()].reduce((sum, entry) => sum + entry.points, 0))
    : 0;

  let riskCategory: RiskAssessment['riskCategory'] = 'Unassessed';
  if (hasData) {
    if (overallScore >= 60) riskCategory = 'High';
    else if (overallScore >= 40) riskCategory = 'Moderate';
    else if (overallScore >= 20) riskCategory = 'Low to Moderate';
    else riskCategory = 'Low';
  }

  findings.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);

  return {
    hasData,
    overallScore,
    healthScore: hasData ? 100 - overallScore : null,
    riskCategory,
    findings,
    domains: [...domainMap.entries()]
      .map(([domain, entry]) => ({ domain, ...entry }))
      .sort((a, b) => b.points - a.points),
    recommendations: hasData ? buildRecommendations(findings, activeConditions) : [],
    evidence,
    latestVital,
    generatedAt: new Date().toISOString(),
    method: 'Rule-based screening of your latest lab biomarkers, logged vitals and active conditions (ACC/AHA blood pressure, ADA glucose, WHO BMI cut-offs; lab reference ranges as reported).',
    disclaimer: 'Informational overview generated from the data in your vault. It is not a diagnosis; discuss any concerns with a qualified clinician.',
  };
}
