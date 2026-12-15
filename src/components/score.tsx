import { Badge, GeneratedBadge, ReviewBadge, ScoreBar } from "./ui";

type Component = { id: string; key: string; label: string; weight: number; score: number | null; known: boolean; explanation: string };
type Score = { total: number | null; attractiveness: number | null; confidence: number; summary: string; generatedBy: string; decision: string; comment: string | null; createdAt: Date; components: Component[] };

/** Explainable score: three distinct numbers plus each weighted component with its explanation. */
export function ScoreBreakdown({ score }: { score: Score }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 text-center">
        <Metric label="Lead score" value={score.total} hint="Conservative: unknown components add nothing" />
        <Metric label="Attractiveness" value={score.attractiveness} hint="Commercial attractiveness on known data only" />
        <Metric label="Confidence" value={score.confidence} suffix="%" hint="Share of weighting backed by data, adjusted for evidence quality" />
      </div>
      <div className="flex flex-wrap gap-1">
        <GeneratedBadge by={score.generatedBy} />
        <ReviewBadge decision={score.decision} />
        <span className="text-xs text-slate-500">Scored {score.createdAt.toLocaleString("en-GB")}</span>
      </div>
      <ul className="space-y-2">
        {score.components.map((c) => (
          <li key={c.id} className="rounded-md border border-slate-100 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{c.label} <span className="text-xs text-slate-500">({c.weight}%)</span></span>
              {c.known ? <ScoreBar value={c.score} label={c.label} /> : <Badge tone="amber">Unknown</Badge>}
            </div>
            <p className="mt-1 text-xs text-slate-600">{c.explanation}</p>
          </li>
        ))}
      </ul>
      {score.comment && <p className="text-xs text-slate-600">Reviewer comment: {score.comment}</p>}
    </div>
  );
}

function Metric({ label, value, suffix, hint }: { label: string; value: number | null; suffix?: string; hint: string }) {
  return (
    <div className="rounded-md bg-slate-50 p-2" title={hint}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value == null ? "—" : `${value}${suffix ?? ""}`}</p>
    </div>
  );
}
