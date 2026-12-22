import { HealthCondition, MedicalRecord, PatientProfile, VaccinationRecord, VitalRecord } from './database';
import { assessRisk } from './risk-engine.service';

/**
 * Offline assistant: answers questions strictly from the patient's vault
 * (biomarkers, vitals, conditions, vaccinations, profile) when no LLM is
 * configured or the LLM call fails. It never invents values.
 */

export interface VaultContext {
  profile: PatientProfile | null;
  records: MedicalRecord[];
  vitals: VitalRecord[];
  conditions: HealthCondition[];
  vaccinations: VaccinationRecord[];
}

export interface VaultAnswer {
  answer: string;
  sources: string[];
}

interface MarkerHit {
  name: string;
  value: string;
  unit: string;
  status: string;
  referenceRange?: string;
  recordName: string;
  date: string;
}

// Plain-language explanations for common markers (educational, non-diagnostic).
const MARKER_INFO: Array<{ pattern: RegExp; aliases: string[]; info: string }> = [
  { pattern: /h(a)?emoglobin$|^hb$/i, aliases: ['hemoglobin', 'haemoglobin', 'hb', 'anemia', 'anaemia'], info: 'Haemoglobin carries oxygen in red blood cells. Low values can indicate anaemia; high values can occur with dehydration or smoking.' },
  { pattern: /platelet/i, aliases: ['platelet', 'platelets', 'plt'], info: 'Platelets help blood clot. Low counts can increase bleeding risk; high counts can occur with inflammation or iron deficiency.' },
  { pattern: /leu[ck]ocyte|wbc/i, aliases: ['wbc', 'white blood', 'leukocyte', 'leucocyte', 'tlc', 'infection'], info: 'White blood cells fight infection. High counts often accompany infection or inflammation; low counts can weaken immunity.' },
  { pattern: /^mcv$/i, aliases: ['mcv', 'mean corpuscular volume'], info: 'MCV is the average size of red blood cells. Low MCV is often seen with iron deficiency; high MCV with vitamin B12 or folate deficiency.' },
  { pattern: /^mchc$/i, aliases: ['mchc'], info: 'MCHC is the haemoglobin concentration inside red cells. Unusually high values are often a sample or measurement artefact and are usually re-checked.' },
  { pattern: /^mch$/i, aliases: ['mch'], info: 'MCH is the average amount of haemoglobin per red blood cell.' },
  { pattern: /rbc/i, aliases: ['rbc', 'red blood cell', 'red cell'], info: 'Red blood cell count measures oxygen-carrying cells.' },
  { pattern: /neutrophil/i, aliases: ['neutrophil'], info: 'Neutrophils are the main white cells that fight bacterial infection.' },
  { pattern: /lymphocyte/i, aliases: ['lymphocyte'], info: 'Lymphocytes are white cells involved in viral defence and immunity.' },
  { pattern: /hba1c|glycated/i, aliases: ['hba1c', 'a1c', 'glycated', 'diabetes'], info: 'HbA1c reflects average blood sugar over about three months: below 5.7% is normal, 5.7-6.4% is the prediabetes range, 6.5% or above is the diabetes range.' },
  { pattern: /glucose|sugar/i, aliases: ['glucose', 'sugar', 'fbs', 'diabetes'], info: 'Fasting glucose of 70-99 mg/dL is normal, 100-125 mg/dL is the prediabetes range and 126 mg/dL or more is the diabetes range (confirmed by repeat testing).' },
  { pattern: /total cholesterol/i, aliases: ['cholesterol', 'lipid'], info: 'Total cholesterol below 200 mg/dL is desirable.' },
  { pattern: /ldl/i, aliases: ['ldl', 'bad cholesterol', 'lipid'], info: 'LDL ("bad") cholesterol builds up in arteries; lower is better, typically below 100 mg/dL.' },
  { pattern: /hdl/i, aliases: ['hdl', 'good cholesterol', 'lipid'], info: 'HDL ("good") cholesterol helps remove cholesterol; above 40 mg/dL (men) or 50 mg/dL (women) is desirable.' },
  { pattern: /triglycer/i, aliases: ['triglyceride', 'lipid'], info: 'Triglycerides below 150 mg/dL are normal; they rise with excess sugar, alcohol and weight.' },
  { pattern: /creatinine/i, aliases: ['creatinine', 'kidney', 'renal'], info: 'Creatinine is filtered by the kidneys; higher values can indicate reduced kidney function.' },
  { pattern: /tsh/i, aliases: ['tsh', 'thyroid'], info: 'TSH controls the thyroid. High TSH suggests an underactive thyroid; low TSH an overactive thyroid.' },
  { pattern: /vitamin d/i, aliases: ['vitamin d', 'vit d'], info: 'Vitamin D supports bones and immunity; below 20 ng/mL is deficient.' },
  { pattern: /b12/i, aliases: ['b12', 'cobalamin'], info: 'Vitamin B12 is needed for nerves and red blood cells; low levels can cause anaemia and tingling.' },
];

const DISCLAIMER = '_This is educational information from your vault, not a diagnosis. Discuss results with your doctor._';

function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(word => word.length > 1);
}

function collectMarkers(records: MedicalRecord[]): MarkerHit[] {
  const hits: MarkerHit[] = [];
  for (const record of records) {
    for (const marker of record.extractedMarkers || []) {
      if (!marker?.name || isNaN(parseFloat(String(marker.value)))) continue;
      hits.push({
        name: marker.name,
        value: String(marker.value),
        unit: marker.unit || '',
        status: marker.status || 'normal',
        referenceRange: marker.referenceRange,
        recordName: record.name,
        date: record.date,
      });
    }
  }
  // newest first
  return hits.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function formatMarker(hit: MarkerHit): string {
  const status = hit.status === 'normal' ? 'within range' : hit.status.toUpperCase();
  const range = hit.referenceRange ? ` (reference ${hit.referenceRange})` : '';
  return `• **${hit.name}: ${hit.value} ${hit.unit}**: ${status}${range}, from "${hit.recordName}" (${hit.date})`;
}

function findMarkersForQuestion(question: string, markers: MarkerHit[]): MarkerHit[] {
  const q = question.toLowerCase();
  const qWords = new Set(words(question));
  const matched = markers.filter(hit => {
    const name = hit.name.toLowerCase();
    const nameWords = words(hit.name).filter(word => word.length > 2 && !['count', 'total', 'serum', 'absolute'].includes(word));
    if (nameWords.some(word => qWords.has(word) || qWords.has(word.replace(/s$/, '')) || qWords.has(`${word}s`))) return true;
    const info = MARKER_INFO.find(entry => entry.pattern.test(name));
    return Boolean(info && info.aliases.some(alias => q.includes(alias)));
  });
  // keep newest value per marker name
  const seen = new Set<string>();
  return matched.filter(hit => {
    const key = hit.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function markerExplanation(hits: MarkerHit[]): string {
  const notes = new Set<string>();
  for (const hit of hits) {
    const info = MARKER_INFO.find(entry => entry.pattern.test(hit.name));
    if (info) notes.add(info.info);
  }
  return notes.size ? `\n\n**What this measures**\n${[...notes].map(note => `• ${note}`).join('\n')}` : '';
}

export function answerFromVault(question: string, context: VaultContext): VaultAnswer {
  const q = question.toLowerCase();
  const { profile, records, vitals, conditions, vaccinations } = context;
  const name = profile?.name?.split(' ')[0] || 'there';
  const markers = collectMarkers(records);

  // 1. App guidance
  if (/how (do|can) i (upload|add a report)|upload a (medical )?report/.test(q)) {
    return {
      answer: 'To add a report, open **Upload Report** in the sidebar, drop a PDF, JPG or PNG, and MedVault extracts the lab values and reference ranges automatically. The record then appears under **Medical Records** and feeds your risk assessment.',
      sources: ['MedVault help'],
    };
  }
  if (/emergency qr|emergency access|qr code/.test(q)) {
    return {
      answer: 'Open **Smart QR Suite** to create a time-limited QR pass (emergency, doctor, pharmacy or general). Responders who scan it see only the data for that pass type, and you can revoke a pass at any time.',
      sources: ['MedVault help'],
    };
  }

  // 2. Specific biomarkers mentioned in the question
  const markerHits = findMarkersForQuestion(question, markers);
  if (markerHits.length > 0) {
    return {
      answer: `Here is what your reports show:\n\n${markerHits.map(formatMarker).join('\n')}${markerExplanation(markerHits)}\n\n${DISCLAIMER}`,
      sources: [...new Set(markerHits.map(hit => hit.recordName))],
    };
  }

  // 3a. A recorded condition mentioned by name takes priority over the general overview
  const namedConditions = conditions.filter(c => words(c.title).some(word => word.length > 3 && q.includes(word)));
  if (namedConditions.length) {
    const lines = namedConditions.map(c => `• **${c.title}**: ${c.status}, ${c.severity}, since ${c.startDate}${c.diagnosis ? `. ${c.diagnosis}` : ''}${c.treatingDoctor ? ` (Dr. ${c.treatingDoctor})` : ''}`);
    return {
      answer: `From your health timeline:\n\n${lines.join('\n')}\n\nI can't judge severity or give treatment advice; follow your doctor's plan and seek care if symptoms worsen or you have trouble breathing, chest pain or confusion.\n\n${DISCLAIMER}`,
      sources: ['Health timeline'],
    };
  }

  // 3. Overall / abnormal / risk questions
  if (/abnormal|out of range|flag|concern|worry|risk|summar|overall|how am i|my health|results?\b|report/.test(q)) {
    const assessment = assessRisk({ profile, records, vitals, conditions });
    if (!assessment.hasData) {
      return {
        answer: `I don't have any lab values, vitals or active conditions for you yet, ${name}. Upload a report or log vitals and I can summarise them.`,
        sources: [],
      };
    }
    const findingLines = assessment.findings.slice(0, 8).map(f => `• **${f.title}** (${f.level}): ${f.detail} Source: ${f.source}${f.date ? `, ${f.date}` : ''}`);
    const body = findingLines.length
      ? `These items are outside the usual range or need follow-up:\n\n${findingLines.join('\n')}`
      : 'None of your latest biomarkers or vitals are outside their reference ranges.';
    return {
      answer: `Your current overview: **${assessment.riskCategory} risk** (score ${assessment.overallScore}/100), based on ${assessment.evidence.biomarkers} biomarkers, ${assessment.evidence.vitals} vital readings and ${assessment.evidence.conditions} active conditions.\n\n${body}\n\n**Suggested next steps**\n${assessment.recommendations.slice(0, 3).map(r => `• ${r}`).join('\n')}\n\n${DISCLAIMER}`,
      sources: [...new Set(assessment.findings.map(f => f.source))].slice(0, 5),
    };
  }

  // 4. Conditions mentioned by name, or general condition questions
  const conditionHits = conditions.filter(c => words(c.title).some(word => word.length > 3 && q.includes(word)));
  const profileConditionHits = (profile?.conditions || []).filter(c => words(c).some(word => word.length > 3 && q.includes(word)));
  if (conditionHits.length || profileConditionHits.length || /condition|illness|diagnos/.test(q)) {
    const list = conditionHits.length ? conditionHits : conditions;
    if (!list.length && !profileConditionHits.length && !(profile?.conditions || []).length) {
      return { answer: 'There are no conditions recorded in your health timeline or profile.', sources: [] };
    }
    const lines = list.map(c => `• **${c.title}**: ${c.status}, ${c.severity}, since ${c.startDate}${c.diagnosis ? `. ${c.diagnosis}` : ''}${c.treatingDoctor ? ` (Dr. ${c.treatingDoctor})` : ''}`);
    const profileLines = (profileConditionHits.length ? profileConditionHits : profile?.conditions || [])
      .filter(c => !list.some(entry => entry.title.toLowerCase() === c.toLowerCase()))
      .map(c => `• **${c}** (listed in your profile)`);
    return {
      answer: `From your health records:\n\n${[...lines, ...profileLines].join('\n')}\n\nI can't judge severity or give treatment advice; please follow your doctor's plan and seek care if symptoms worsen.`,
      sources: ['Health timeline', 'Patient profile'],
    };
  }

  // 5. Allergies
  if (/allerg/.test(q)) {
    const allergies = profile?.allergies || [];
    return {
      answer: allergies.length
        ? `Your profile lists these allergies: **${allergies.join(', ')}**. They are included in your emergency QR pass.`
        : 'No allergies are listed in your profile. Add them under **Profile** so they appear on your emergency QR pass.',
      sources: ['Patient profile'],
    };
  }

  // 6. Vaccinations
  if (/vaccin|immuni|booster|shot|dose/.test(q)) {
    if (!vaccinations.length) {
      return { answer: 'No vaccinations are recorded yet. Add them under **Vaccine Passport**.', sources: [] };
    }
    const due = vaccinations.filter(v => v.nextDueDate).sort((a, b) => (a.nextDueDate || '').localeCompare(b.nextDueDate || ''));
    const lines = vaccinations.map(v => `• **${v.vaccineName}** (${v.targetDisease || 'n/a'}): dose ${v.doseNumber}/${v.totalDoses} on ${v.dateAdministered}${v.nextDueDate ? `, next due ${v.nextDueDate}` : ''}`);
    return {
      answer: `Your recorded vaccinations:\n\n${lines.join('\n')}${due.length ? `\n\nNext due: **${due[0].vaccineName}** on ${due[0].nextDueDate}.` : ''}`,
      sources: ['Vaccine passport'],
    };
  }

  // 7. Medications / prescriptions
  if (/medic|prescri|drug|tablet|pill/.test(q)) {
    const prescriptions = records.filter(r => r.category === 'Prescription');
    return {
      answer: prescriptions.length
        ? `Prescriptions in your vault:\n\n${prescriptions.map(r => `• **${r.name}** (${r.date}): ${r.summary}`).join('\n')}`
        : 'There are no prescriptions in your vault yet. Upload one under **Upload Report**.',
      sources: prescriptions.map(r => r.name),
    };
  }

  // 8. Vitals
  if (/vital|blood pressure|\bbp\b|pressure|heart rate|pulse|weight|bmi/.test(q)) {
    if (!vitals.length) {
      return { answer: 'You have not logged any vitals yet. Use **Biomarker Trends → Log New Vitals**.', sources: [] };
    }
    const latest = [...vitals].sort((a, b) => a.date.localeCompare(b.date))[vitals.length - 1];
    return {
      answer: `Your latest vitals (${latest.date}):\n\n• **Blood pressure**: ${latest.systolic}/${latest.diastolic} mmHg\n• **Heart rate**: ${latest.heartRate} bpm\n• **Blood glucose**: ${latest.bloodGlucose} mg/dL\n• **Weight**: ${latest.weightKg} kg\n\nYou have ${vitals.length} reading(s) in total; see **Biomarker Trends** for charts.`,
      sources: ['Logged vitals'],
    };
  }

  // 9. Nothing matched: be explicit about what is (and isn't) in the vault
  if (!records.length && !vitals.length && !conditions.length) {
    return {
      answer: `Hi ${name}, your vault is empty so far. Upload a lab report or log vitals and I can answer questions about your values.`,
      sources: [],
    };
  }
  const available = [...new Set(markers.map(hit => hit.name))].slice(0, 12);
  return {
    answer: `I couldn't find anything about that in your vault. I can answer questions about the values stored there${available.length ? `, for example: ${available.join(', ')}` : ''}, as well as your vitals, conditions, allergies, vaccinations and prescriptions. Try "Is anything abnormal in my reports?"\n\n_General medical questions need the Gemini AI service, which is not configured._`,
    sources: [],
  };
}
