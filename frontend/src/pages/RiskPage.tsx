import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Activity, BrainCircuit, CircleAlert, HeartPulse, Sparkles, ShieldAlert, Upload } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type RiskLevel = "normal" | "borderline" | "elevated" | "high";

interface RiskFinding {
  domain: string;
  level: RiskLevel;
  title: string;
  detail: string;
  source: string;
  date?: string;
}

interface RiskAssessment {
  hasData: boolean;
  overallScore: number;
  healthScore: number | null;
  riskCategory: string;
  findings: RiskFinding[];
  domains: Array<{ domain: string; level: RiskLevel; points: number; findings: number }>;
  recommendations: string[];
  evidence: { records: number; biomarkers: number; vitals: number; conditions: number };
  generatedAt: string;
  method: string;
  disclaimer: string;
}

const LEVEL_STYLES: Record<RiskLevel, { label: string; className: string }> = {
  normal: { label: "Normal", className: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" },
  borderline: { label: "Borderline", className: "bg-amber-500/10 text-amber-600 border-amber-500/30" },
  elevated: { label: "Elevated", className: "bg-orange-500/10 text-orange-600 border-orange-500/30" },
  high: { label: "High", className: "bg-red-500/10 text-red-600 border-red-500/30" },
};

function LevelBadge({ level }: { level: RiskLevel }) {
  const style = LEVEL_STYLES[level] || LEVEL_STYLES.normal;
  return (
    <Badge variant="outline" className={cn("text-[11px] font-semibold", style.className)}>
      {style.label}
    </Badge>
  );
}

export function RiskPage() {
  const [risk, setRisk] = useState<RiskAssessment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getRiskAnalysis()
      .then((data) => setRisk(data))
      .catch((err) => setError(err.message || "Could not load the risk assessment."))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <AppShell title="AI Health Risk Assessment" description="Computing your risk overview from your vault…">
        <div className="surface-card p-12 text-center text-sm text-muted-foreground">Analysing your records and vitals…</div>
      </AppShell>
    );
  }

  if (error || !risk) {
    return (
      <AppShell title="AI Health Risk Assessment" description="An informational risk overview grounded in your verified records — not a diagnosis.">
        <div className="surface-card p-12 text-center">
          <CircleAlert className="mx-auto size-8 text-destructive" />
          <p className="mt-3 font-semibold">Risk assessment unavailable</p>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        </div>
      </AppShell>
    );
  }

  const score = risk.overallScore;

  return (
    <AppShell
      title="AI Health Risk Assessment"
      description="An informational risk overview grounded in your verified records — not a diagnosis."
    >
      {!risk.hasData ? (
        <div className="surface-card p-12 text-center flex flex-col items-center justify-center rounded-2xl">
          <span className="flex size-16 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
            <ShieldAlert className="size-8 text-primary" />
          </span>
          <h3 className="mt-4 text-lg font-bold">Nothing to assess yet</h3>
          <p className="mt-1.5 text-sm text-muted-foreground max-w-md">
            MedVault does not generate synthetic risk scores. Upload a lab report with biomarkers, log your vitals,
            or record an active condition to compute your assessment.
          </p>
          <div className="mt-6 flex gap-2">
            <Button asChild>
              <Link to="/upload">
                <Upload className="size-4 mr-1.5" /> Upload a report
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/analytics">
                <HeartPulse className="size-4 mr-1.5" /> Log vitals
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="surface-card flex flex-col items-center p-8 text-center">
              <div
                className="relative flex size-44 items-center justify-center rounded-full"
                style={{
                  background: `conic-gradient(var(--color-primary) ${score * 3.6}deg, var(--color-muted) 0deg)`,
                }}
              >
                <div className="flex size-32 flex-col items-center justify-center rounded-full bg-card">
                  <p className="text-4xl font-extrabold tracking-tight">{score}</p>
                  <p className="text-xs text-muted-foreground">risk score / 100</p>
                </div>
              </div>
              <Badge className="mt-6" variant="secondary">
                {risk.riskCategory} risk
              </Badge>
              <div className="mt-6 w-full rounded-xl bg-surface p-4 text-left space-y-1.5 text-sm">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Evidence used</p>
                <div className="flex justify-between"><span className="text-muted-foreground">Lab biomarkers</span><span className="font-semibold">{risk.evidence.biomarkers}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Vital readings</span><span className="font-semibold">{risk.evidence.vitals}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Active conditions</span><span className="font-semibold">{risk.evidence.conditions}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Documents</span><span className="font-semibold">{risk.evidence.records}</span></div>
              </div>
            </div>

            <div className="surface-card p-6 lg:col-span-2">
              <div className="flex items-center gap-2">
                <Activity className="size-[18px] text-primary" />
                <h2 className="font-bold">Findings</h2>
              </div>
              {risk.findings.length === 0 ? (
                <p className="mt-6 rounded-xl bg-surface p-4 text-sm text-muted-foreground">
                  No out-of-range values found in your latest biomarkers, vitals or conditions.
                </p>
              ) : (
                <ul className="mt-5 space-y-3">
                  {risk.findings.map((finding, index) => (
                    <li key={`${finding.title}-${index}`} className="rounded-xl border border-border p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold">{finding.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {finding.domain} · {finding.source}
                            {finding.date ? ` · ${finding.date}` : ""}
                          </p>
                        </div>
                        <LevelBadge level={finding.level} />
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">{finding.detail}</p>
                    </li>
                  ))}
                </ul>
              )}

              {risk.domains.length > 0 && (
                <div className="mt-6 space-y-3">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Contribution by area</p>
                  {risk.domains.map((domain) => (
                    <div key={domain.domain}>
                      <div className="flex items-center justify-between text-sm">
                        <span>{domain.domain}</span>
                        <span className="text-xs text-muted-foreground">{domain.points} pts · {domain.findings} finding(s)</span>
                      </div>
                      <Progress value={Math.min(domain.points * 4, 100)} className="mt-1.5 h-2" />
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-8 flex items-start gap-3 rounded-xl bg-accent p-4">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-accent-foreground" />
                <div className="text-xs text-muted-foreground space-y-1">
                  <p>{risk.disclaimer}</p>
                  <p>{risk.method}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="surface-card mt-6 p-6">
            <div className="flex items-center gap-2">
              <Sparkles className="size-[18px] text-primary" />
              <h2 className="font-bold">Personalized Guidance</h2>
            </div>
            <ul className="mt-5 grid gap-3 md:grid-cols-2">
              {risk.recommendations.map((recommendation) => (
                <li key={recommendation} className="flex gap-3 rounded-xl bg-surface p-4 text-sm">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                  {recommendation}
                </li>
              ))}
            </ul>
            <Button variant="outline" className="mt-5" asChild>
              <Link to="/assistant">
                <BrainCircuit className="size-4" /> Discuss with MedVault AI
              </Link>
            </Button>
          </div>
        </>
      )}
    </AppShell>
  );
}
export default RiskPage;
