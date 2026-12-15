// Explainable lead-scoring engine. Pure and deterministic.
//
// Three numbers are produced and must not be conflated:
//  • total           – conservative 0–100 lead score; unknown components contribute nothing.
//  • attractiveness  – commercial attractiveness, averaged over the components we have data for.
//  • confidence      – qualification confidence: how much of the weighting is backed by data,
//                      adjusted for the quality of the evidence.

export type ComponentKey = "icp_fit" | "consulting_need" | "capability" | "relationship" | "timing";

export const DEFAULT_WEIGHTS: Array<{ key: ComponentKey; label: string; weight: number }> = [
  { key: "icp_fit", label: "Ideal client profile fit", weight: 25 },
  { key: "consulting_need", label: "Evidence of consulting need", weight: 25 },
  { key: "capability", label: "Capability alignment", weight: 20 },
  { key: "relationship", label: "Relationship accessibility", weight: 15 },
  { key: "timing", label: "Timing and urgency", weight: 15 },
];

export type IcpConfig = {
  sectors: string[];
  minEmployees: number | null;
  maxEmployees: number | null;
  countries: string[]; // e.g. ["United Kingdom", "England", "Scotland", "Wales", "Northern Ireland"]
};

export type ScoringInput = {
  org: {
    sector?: string | null;
    employeeCount?: number | null;
    companyStatus?: string | null;
    country?: string | null;
    relationshipStatus: string;
    restricted: boolean;
  };
  signals: Array<{
    status: string;
    evidenceStrength: string;
    review: string;
    publishedAt?: Date | null;
    eventDate?: Date | null;
    detectedAt: Date;
    deadline?: Date | null;
    title: string;
  }>;
  bestServiceMatch: { score: number; serviceName: string } | null;
  serviceCatalogueSize: number;
  relationships: Array<{ strength: string; type: string }>;
  verifiedStakeholders: number;
  icp: IcpConfig;
  weights: Array<{ key: string; label: string; weight: number }>;
  now?: Date;
};

export type ComponentResult = {
  key: ComponentKey;
  label: string;
  weight: number;
  score: number | null;
  known: boolean;
  explanation: string;
  evidence: string[];
};

export type ScoreResult = {
  total: number | null;
  attractiveness: number | null;
  confidence: number;
  components: ComponentResult[];
  summary: string;
};

const DAY = 24 * 60 * 60 * 1000;

export function validateWeights(weights: Array<{ weight: number }>): string | null {
  if (weights.some((w) => !Number.isInteger(w.weight) || w.weight < 0 || w.weight > 100)) return "Each weight must be a whole number between 0 and 100.";
  const sum = weights.reduce((a, w) => a + w.weight, 0);
  if (sum !== 100) return `Weights must total 100 (currently ${sum}).`;
  return null;
}

function icpFit(input: ScoringInput): Omit<ComponentResult, "key" | "label" | "weight"> {
  const { org, icp } = input;
  const parts: number[] = [];
  const ev: string[] = [];
  const unknown: string[] = [];
  if (org.sector) {
    const inIcp = icp.sectors.length === 0 || icp.sectors.includes(org.sector);
    parts.push(inIcp ? 100 : 20);
    ev.push(`Sector “${org.sector}” ${inIcp ? "is" : "is not"} a target sector.`);
  } else unknown.push("sector");
  if (org.employeeCount != null) {
    const n = org.employeeCount;
    const min = icp.minEmployees ?? 0;
    const max = icp.maxEmployees ?? Infinity;
    const s = n >= min && n <= max ? 100 : n >= min * 0.5 && n <= max * 2 ? 50 : 10;
    parts.push(s);
    ev.push(`${n.toLocaleString("en-GB")} employees vs target range ${min.toLocaleString("en-GB")}–${max === Infinity ? "∞" : max.toLocaleString("en-GB")}.`);
  } else unknown.push("employee count");
  if (org.companyStatus) {
    const active = org.companyStatus.toLowerCase() === "active";
    parts.push(active ? 100 : 0);
    ev.push(`Company status: ${org.companyStatus}.`);
  } else unknown.push("company status");
  if (org.country) {
    const inGeo = icp.countries.length === 0 || icp.countries.some((c) => c.toLowerCase() === org.country!.toLowerCase());
    parts.push(inGeo ? 100 : 30);
    ev.push(`Located in ${org.country}${inGeo ? " (target geography)" : " (outside target geography)"}.`);
  } else unknown.push("location");
  if (!parts.length) return { score: null, known: false, explanation: "Unknown — no sector, size, status or location data is recorded.", evidence: [] };
  const score = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
  return {
    score,
    known: true,
    explanation: `${ev.join(" ")}${unknown.length ? ` Not known: ${unknown.join(", ")} (excluded, not assumed).` : ""}`,
    evidence: ev,
  };
}

const STATUS_BASE: Record<string, number> = { CONFIRMED_PURCHASING: 90, POTENTIAL_DEMAND: 65, UNVERIFIED_HYPOTHESIS: 35 };
const STRENGTH_ADJ: Record<string, number> = { STRONG: 10, MODERATE: 0, WEAK: -10 };
const STRENGTH_FACTOR: Record<string, number> = { STRONG: 1, MODERATE: 0.85, WEAK: 0.65 };

function liveSignals(input: ScoringInput) {
  return input.signals.filter((s) => s.review !== "DISMISSED");
}

function consultingNeed(input: ScoringInput): Omit<ComponentResult, "key" | "label" | "weight"> {
  const sigs = liveSignals(input);
  if (!sigs.length) return { score: null, known: false, explanation: "Unknown — no undismissed signals. Absence of signals is not evidence of absence of need.", evidence: [] };
  const scored = sigs
    .map((s) => ({ s, v: (STATUS_BASE[s.status] ?? 30) + (STRENGTH_ADJ[s.evidenceStrength] ?? 0) + (s.review === "CONFIRMED" ? 5 : 0) }))
    .sort((a, b) => b.v - a.v);
  const corroboration = Math.min(10, (scored.length - 1) * 5);
  const score = Math.max(0, Math.min(100, scored[0].v + corroboration));
  return {
    score,
    known: true,
    explanation: `Strongest signal: “${scored[0].s.title}” (${scored[0].s.status.replace(/_/g, " ").toLowerCase()}, ${scored[0].s.evidenceStrength.toLowerCase()} evidence${scored[0].s.review === "CONFIRMED" ? ", confirmed by a user" : ""}).${corroboration ? ` +${corroboration} for ${scored.length - 1} corroborating signal(s).` : ""}`,
    evidence: scored.slice(0, 3).map((x) => x.s.title),
  };
}

function capability(input: ScoringInput): Omit<ComponentResult, "key" | "label" | "weight"> {
  if (input.serviceCatalogueSize === 0) return { score: null, known: false, explanation: "Unknown — the service catalogue is empty.", evidence: [] };
  if (input.bestServiceMatch) {
    return {
      score: input.bestServiceMatch.score,
      known: true,
      explanation: `Best catalogue match: ${input.bestServiceMatch.serviceName} (${input.bestServiceMatch.score}/100).`,
      evidence: [input.bestServiceMatch.serviceName],
    };
  }
  if (!liveSignals(input).length) return { score: null, known: false, explanation: "Unknown — there are no signals to match against the service catalogue.", evidence: [] };
  return { score: 10, known: true, explanation: "No catalogue service matched the detected signals.", evidence: [] };
}

const REL_STRENGTH: Record<string, number> = { STRONG: 85, MODERATE: 65, WEAK: 40 };

function relationship(input: ScoringInput): Omit<ComponentResult, "key" | "label" | "weight"> {
  const { org } = input;
  if (org.restricted || org.relationshipStatus === "RESTRICTED")
    return { score: 0, known: true, explanation: "Account is restricted — do not approach without clearance from the account owner / risk team.", evidence: [] };
  if (org.relationshipStatus === "EXISTING_CLIENT")
    return { score: 90, known: true, explanation: "Existing client — coordinate with the account owner before any approach.", evidence: ["Existing client"] };
  const best = input.relationships.map((r) => REL_STRENGTH[r.strength] ?? 30).sort((a, b) => b - a)[0];
  if (best != null) {
    const base = org.relationshipStatus === "FORMER_CLIENT" ? Math.max(best, 60) : best;
    return { score: base, known: true, explanation: `${input.relationships.length} recorded relationship(s); strongest is ${base >= 85 ? "strong" : base >= 65 ? "moderate" : "weak"}.`, evidence: [] };
  }
  if (org.relationshipStatus === "FORMER_CLIENT") return { score: 60, known: true, explanation: "Former client; no current relationship recorded.", evidence: [] };
  if (input.verifiedStakeholders > 0)
    return { score: 30, known: true, explanation: `No relationships recorded, but ${input.verifiedStakeholders} verified stakeholder(s) identified for a cold approach.`, evidence: [] };
  return { score: null, known: false, explanation: "Unknown — no relationship, CRM or verified stakeholder data recorded.", evidence: [] };
}

function timing(input: ScoringInput): Omit<ComponentResult, "key" | "label" | "weight"> {
  const now = (input.now ?? new Date()).getTime();
  const sigs = liveSignals(input);
  const deadlines = sigs.map((s) => s.deadline).filter((d): d is Date => !!d);
  const future = deadlines.filter((d) => d.getTime() > now).sort((a, b) => a.getTime() - b.getTime());
  if (future.length) {
    const days = Math.ceil((future[0].getTime() - now) / DAY);
    const score = days <= 14 ? 100 : days <= 60 ? 90 : 70;
    return { score, known: true, explanation: `Procurement deadline in ${days} day(s) (${future[0].toISOString().slice(0, 10)}).`, evidence: [] };
  }
  const dates = sigs.map((s) => s.eventDate ?? s.publishedAt).filter((d): d is Date => !!d);
  if (!dates.length) {
    if (deadlines.length) return { score: 10, known: true, explanation: "All procurement deadlines have passed.", evidence: [] };
    return { score: null, known: false, explanation: "Unknown — no dated signals.", evidence: [] };
  }
  const latest = Math.max(...dates.map((d) => d.getTime()));
  const age = Math.floor((now - latest) / DAY);
  const score = age <= 30 ? 90 : age <= 90 ? 70 : age <= 180 ? 50 : 25;
  return { score, known: true, explanation: `Most recent dated development was ${age} day(s) ago.`, evidence: [] };
}

export function computeScore(input: ScoringInput): ScoreResult {
  const fns: Record<ComponentKey, (i: ScoringInput) => Omit<ComponentResult, "key" | "label" | "weight">> = {
    icp_fit: icpFit,
    consulting_need: consultingNeed,
    capability,
    relationship,
    timing,
  };
  const components: ComponentResult[] = input.weights
    .filter((w): w is { key: ComponentKey; label: string; weight: number } => w.key in fns)
    .map((w) => ({ key: w.key, label: w.label, weight: w.weight, ...fns[w.key](input) }));

  const known = components.filter((c) => c.known && c.score != null);
  const knownWeight = known.reduce((a, c) => a + c.weight, 0);
  const totalWeight = components.reduce((a, c) => a + c.weight, 0) || 100;
  const weighted = known.reduce((a, c) => a + c.weight * (c.score as number), 0);

  const total = known.length ? Math.round(weighted / totalWeight) : null;
  const attractiveness = known.length && knownWeight ? Math.round(weighted / knownWeight) : null;

  const sigs = liveSignals(input);
  const quality = sigs.length ? Math.max(...sigs.map((s) => STRENGTH_FACTOR[s.evidenceStrength] ?? 0.65)) : 1;
  const confidence = Math.round((knownWeight / totalWeight) * 100 * quality);

  const unknown = components.filter((c) => !c.known).map((c) => c.label.toLowerCase());
  const summary =
    total == null
      ? "Insufficient data to score this lead."
      : `Lead score ${total}/100 (attractiveness ${attractiveness}/100 on known data, confidence ${confidence}%).` +
        (unknown.length ? ` Unknown: ${unknown.join(", ")}.` : " All components are backed by data.");

  return { total, attractiveness, confidence, components, summary };
}
