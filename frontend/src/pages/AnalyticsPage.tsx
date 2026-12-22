import { Link } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from "recharts";
import type { ReactElement } from "react";
import { Plus, Activity, Upload, LineChart as ChartIcon, FileText, Download, Calendar, HeartPulse, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ClinicalDossierModal } from "@/components/clinical-dossier-modal";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const axis = { tickLine: false, axisLine: false, fontSize: 11, stroke: "hsl(var(--muted-foreground))" } as const;

function ChartCard({
  title,
  unit,
  latest,
  delta,
  positive,
  target,
  children,
}: {
  title: string;
  unit: string;
  latest: string;
  delta: string;
  positive: boolean;
  target?: string;
  children: ReactElement;
}) {
  return (
    <div className="surface-card p-5 sm:p-6 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-base">{title}</h3>
          <p className="text-xs text-muted-foreground">{unit}</p>
          {target && (
            <p className="text-[11px] font-mono text-emerald-400 mt-0.5">Target: {target}</p>
          )}
        </div>
        <div className="text-right">
          <p className="text-2xl font-extrabold tracking-tight">{latest}</p>
          <Badge variant={positive ? "secondary" : "outline"} className="text-xs mt-1">
            {delta}
          </Badge>
        </div>
      </div>
      <div className="h-[230px] pt-2">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  const [vitals, setVitals] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [conditions, setConditions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [dossierOpen, setDossierOpen] = useState(false);
  const [timeframe, setTimeframe] = useState<"3m" | "6m" | "1y" | "all">("all");

  const emptyVital = {
    date: new Date().toISOString().split("T")[0],
    systolic: "",
    diastolic: "",
    heartRate: "",
    bloodGlucose: "",
    weightKg: "",
  };
  const [newVital, setNewVital] = useState(emptyVital);
  const [saving, setSaving] = useState(false);

  const loadData = () => {
    setLoading(true);
    Promise.all([
      api.getVitals().catch(() => []),
      api.getRecords().catch(() => []),
      api.getConditions().catch(() => []),
    ]).then(([vitalsData, recordsData, condData]) => {
      if (Array.isArray(vitalsData)) setVitals(vitalsData);
      if (Array.isArray(recordsData)) setRecords(recordsData);
      if (Array.isArray(condData)) setConditions(condData);
      setLoading(false);
    });
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAddVital = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const response = await api.addVital({
        date: newVital.date,
        systolic: Number(newVital.systolic),
        diastolic: Number(newVital.diastolic),
        heartRate: Number(newVital.heartRate),
        bloodGlucose: Number(newVital.bloodGlucose),
        weightKg: Number(newVital.weightKg),
      });
      const added = response.vital ?? response;
      setVitals((prev) => [...prev, added].sort((a, b) => String(a.date).localeCompare(String(b.date))));
      toast.success("Vital parameters recorded successfully!");
      setNewVital(emptyVital);
      setOpen(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to save vital entry");
    } finally {
      setSaving(false);
    }
  };

  // Filter vitals by timeframe
  const filteredVitals = useMemo(() => {
    if (!vitals || vitals.length === 0) return [];
    const now = new Date();
    return vitals.filter((v) => {
      if (timeframe === "all") return true;
      const vDate = new Date(v.date);
      const diffMonths = (now.getFullYear() - vDate.getFullYear()) * 12 + (now.getMonth() - vDate.getMonth());
      if (timeframe === "3m") return diffMonths <= 3;
      if (timeframe === "6m") return diffMonths <= 6;
      if (timeframe === "1y") return diffMonths <= 12;
      return true;
    });
  }, [vitals, timeframe]);

  const latestVital = vitals.length > 0 ? vitals[vitals.length - 1] : null;
  const firstVital = vitals.length > 1 ? vitals[0] : null;
  const noData = "No readings yet";

  const glucoseStatus = (value: number) =>
    value >= 126 ? "Diabetes range (≥ 126)" : value >= 100 ? "Prediabetes range (100–125)" : value < 70 ? "Low (< 70)" : "Normal (70–99)";
  const pressureStatus = (systolic: number, diastolic: number) =>
    systolic >= 140 || diastolic >= 90
      ? "Stage 2 hypertension"
      : systolic >= 130 || diastolic >= 80
        ? "Stage 1 hypertension"
        : systolic >= 120 ? "Elevated" : "Normal (< 120/80)";
  const heartRateStatus = (value: number) =>
    value > 100 ? "Above 100 bpm" : value < 50 ? "Below 50 bpm" : "Typical resting range";
  const weightChange = latestVital && firstVital
    ? Math.round((Number(latestVital.weightKg) - Number(firstVital.weightKg)) * 10) / 10
    : null;
  const autoDomain = ["dataMin - 10", "dataMax + 10"] as [string, string];

  return (
    <AppShell
      title="Longitudinal Biomarker Trends"
      description="Track physiological trajectories, metabolic stability, and cardiovascular health across time."
    >
      <div className="space-y-6">
        {/* Top Control Bar */}
        <div className="surface-card p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold uppercase text-muted-foreground mr-1">Timeframe:</span>
              {(["3m", "6m", "1y", "all"] as const).map((tf) => (
                <Button
                  key={tf}
                  size="sm"
                  variant={timeframe === tf ? "default" : "ghost"}
                  className="text-xs h-8 px-3 rounded-lg"
                  onClick={() => setTimeframe(tf)}
                >
                  {tf === "3m" ? "3 Months" : tf === "6m" ? "6 Months" : tf === "1y" ? "1 Year" : "All Time"}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setDossierOpen(true)} className="text-xs h-9">
                <Download className="size-3.5 mr-1.5" /> Doctor Dossier PDF
              </Button>
              <Button size="sm" onClick={() => setOpen(true)} className="text-xs h-9 bg-primary font-bold">
                <Plus className="size-4 mr-1.5" /> Log New Vitals
              </Button>
            </div>
          </div>
        </div>

        {!loading && vitals.length === 0 && (
          <div className="surface-card flex flex-col items-center gap-3 p-6 text-center sm:flex-row sm:text-left">
            <HeartPulse className="size-6 shrink-0 text-primary" />
            <p className="flex-1 text-sm text-muted-foreground">
              No vitals logged yet. Charts fill in as you add readings — use <span className="font-semibold">Log New Vitals</span> to record blood pressure, glucose, heart rate and weight.
            </p>
          </div>
        )}

        {/* Multi-Chart Grid */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* 1. Fasting Blood Glucose Trend */}
          <ChartCard
            title="Fasting Blood Glucose"
            unit="Capillary / Serum blood glucose (mg/dL)"
            latest={latestVital ? `${latestVital.bloodGlucose} mg/dL` : "—"}
            delta={latestVital ? glucoseStatus(Number(latestVital.bloodGlucose)) : noData}
            positive={latestVital ? latestVital.bloodGlucose >= 70 && latestVital.bloodGlucose < 100 : true}
            target="70 – 99 mg/dL"
          >
            <AreaChart data={filteredVitals}>
              <defs>
                <linearGradient id="glucoseGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="date" {...axis} />
              <YAxis domain={autoDomain} allowDecimals={false} {...axis} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  borderColor: "hsl(var(--border))",
                  borderRadius: "12px",
                  fontSize: "12px",
                }}
              />
              <ReferenceLine y={100} stroke="#f59e0b" strokeDasharray="3 3" label={{ value: "Pre-diabetes Threshold (100)", fill: "#f59e0b", fontSize: 10 }} />
              <Area type="monotone" dataKey="bloodGlucose" stroke="hsl(var(--primary))" strokeWidth={2.5} fill="url(#glucoseGrad)" name="Glucose (mg/dL)" />
            </AreaChart>
          </ChartCard>

          {/* 2. Blood Pressure (Systolic / Diastolic) */}
          <ChartCard
            title="Blood Pressure (Systolic / Diastolic)"
            unit="Sphygmomanometer reading (mmHg)"
            latest={latestVital ? `${latestVital.systolic}/${latestVital.diastolic} mmHg` : "—"}
            delta={latestVital ? pressureStatus(Number(latestVital.systolic), Number(latestVital.diastolic)) : noData}
            positive={latestVital ? latestVital.systolic < 120 && latestVital.diastolic < 80 : true}
            target="< 120/80 mmHg"
          >
            <LineChart data={filteredVitals}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="date" {...axis} />
              <YAxis domain={autoDomain} allowDecimals={false} {...axis} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  borderColor: "hsl(var(--border))",
                  borderRadius: "12px",
                  fontSize: "12px",
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
              <ReferenceLine y={120} stroke="#10b981" strokeDasharray="3 3" />
              <Line type="monotone" dataKey="systolic" stroke="#ef4444" strokeWidth={2.5} dot={{ r: 3 }} name="Systolic (mmHg)" />
              <Line type="monotone" dataKey="diastolic" stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 3 }} name="Diastolic (mmHg)" />
            </LineChart>
          </ChartCard>

          {/* 3. Resting Heart Rate */}
          <ChartCard
            title="Resting Heart Rate"
            unit="Cardiac pulse frequency (bpm)"
            latest={latestVital ? `${latestVital.heartRate} bpm` : "—"}
            delta={latestVital ? heartRateStatus(Number(latestVital.heartRate)) : noData}
            positive={latestVital ? latestVital.heartRate >= 50 && latestVital.heartRate <= 100 : true}
            target="60 – 100 bpm"
          >
            <AreaChart data={filteredVitals}>
              <defs>
                <linearGradient id="hrGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="date" {...axis} />
              <YAxis domain={autoDomain} allowDecimals={false} {...axis} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  borderColor: "hsl(var(--border))",
                  borderRadius: "12px",
                  fontSize: "12px",
                }}
              />
              <Area type="monotone" dataKey="heartRate" stroke="#10b981" strokeWidth={2.5} fill="url(#hrGrad)" name="Heart Rate (bpm)" />
            </AreaChart>
          </ChartCard>

          {/* 4. Body Weight Trajectory */}
          <ChartCard
            title="Body Weight Trajectory"
            unit="Recorded patient mass (kg)"
            latest={latestVital ? `${latestVital.weightKg} kg` : "—"}
            delta={weightChange === null ? (latestVital ? "First reading" : noData) : `${weightChange > 0 ? "+" : ""}${weightChange} kg since ${firstVital?.date}`}
            positive={true}
            target="BMI 18.5 – 24.9"
          >
            <LineChart data={filteredVitals}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="date" {...axis} />
              <YAxis domain={["dataMin - 3", "dataMax + 3"]} {...axis} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  borderColor: "hsl(var(--border))",
                  borderRadius: "12px",
                  fontSize: "12px",
                }}
              />
              <Line type="monotone" dataKey="weightKg" stroke="#8b5cf6" strokeWidth={2.5} dot={{ r: 4 }} name="Weight (kg)" />
            </LineChart>
          </ChartCard>
        </div>
      </div>

      {/* Modal: Log Vital Reading */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <HeartPulse className="size-5 text-primary" />
              Log Physiological Vital Reading
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleAddVital} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="v-date">Measurement Date</Label>
              <Input
                id="v-date"
                type="date"
                required
                max={new Date().toISOString().split("T")[0]}
                value={newVital.date}
                onChange={(e) => setNewVital({ ...newVital, date: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="v-sys">Systolic BP (mmHg)</Label>
                <Input
                  id="v-sys"
                  type="number"
                  required
                  value={newVital.systolic}
                  onChange={(e) => setNewVital({ ...newVital, systolic: e.target.value })}
                  min={60} max={260} placeholder="e.g. 120"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="v-dia">Diastolic BP (mmHg)</Label>
                <Input
                  id="v-dia"
                  type="number"
                  required
                  value={newVital.diastolic}
                  onChange={(e) => setNewVital({ ...newVital, diastolic: e.target.value })}
                  min={30} max={160} placeholder="e.g. 80"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="v-glu">Fasting Glucose (mg/dL)</Label>
                <Input
                  id="v-glu"
                  type="number"
                  required
                  value={newVital.bloodGlucose}
                  onChange={(e) => setNewVital({ ...newVital, bloodGlucose: e.target.value })}
                  min={20} max={800} placeholder="e.g. 95"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="v-hr">Heart Rate (bpm)</Label>
                <Input
                  id="v-hr"
                  type="number"
                  required
                  value={newVital.heartRate}
                  onChange={(e) => setNewVital({ ...newVital, heartRate: e.target.value })}
                  min={25} max={250} placeholder="e.g. 72"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="v-wt">Body Weight (kg)</Label>
              <Input
                id="v-wt"
                type="number"
                step="0.1"
                required
                value={newVital.weightKg}
                onChange={(e) => setNewVital({ ...newVital, weightKg: e.target.value })}
                  min={2} max={350} placeholder="e.g. 70.5"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save Vital Record"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Doctor Dossier Modal */}
      <ClinicalDossierModal
        open={dossierOpen}
        onOpenChange={setDossierOpen}
        conditions={conditions}
        records={records}
      />
    </AppShell>
  );
}

export default AnalyticsPage;
