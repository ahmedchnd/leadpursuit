// Consulting capability matching. Pure module.
// Rule-based matching and assessments only use the signal record, the organisation record
// and the administrator-approved service catalogue — no invented credentials or engagements.

export type ServiceLike = {
  id: string;
  name: string;
  practice: string;
  description: string;
  targetChallenges: string[];
  industries: string[];
  buyerPersonas: string[];
  deliveryCapabilities: string[];
  approvedCredentials: string[];
  caseStudies: string[];
  triggerKeywords: string[];
};

export type SignalLike = {
  title: string;
  description?: string | null;
  category: string;
  status: string;
  evidenceStrength: string;
  sourceUrl?: string | null;
  sourcePublisher?: string | null;
  publishedAt?: Date | string | null;
};

export type OrgLike = { name: string; sector?: string | null };

/** Which signal categories each example practice typically responds to. Unlisted pairs score 0. */
const CATEGORY_AFFINITY: Record<string, string[]> = {
  "Technology Transformation": ["DIGITAL_TRANSFORMATION", "CLOUD_MODERNISATION", "ERP_TRANSFORMATION", "TECH_RECRUITMENT", "LEADERSHIP_APPOINTMENT", "MERGERS_ACQUISITIONS", "SEPARATION_DIVESTMENT"],
  "Data & AI": ["AI_ADOPTION", "DIGITAL_TRANSFORMATION", "TECH_RECRUITMENT", "REGULATORY_CHANGE"],
  Cybersecurity: ["CYBER_RESILIENCE", "REGULATORY_CHANGE", "CLOUD_MODERNISATION", "MERGERS_ACQUISITIONS"],
  "Business Transformation": ["RESTRUCTURING_COST", "OPERATIONAL_CHANGE", "ORGANISATIONAL_EXPANSION", "LEADERSHIP_APPOINTMENT", "STRATEGIC_INVESTMENT"],
  "Operational Improvement": ["RESTRUCTURING_COST", "OPERATIONAL_CHANGE", "ORGANISATIONAL_EXPANSION"],
  Deals: ["MERGERS_ACQUISITIONS", "SEPARATION_DIVESTMENT", "STRATEGIC_INVESTMENT"],
  "Finance Transformation": ["ERP_TRANSFORMATION", "RESTRUCTURING_COST", "REGULATORY_CHANGE", "MERGERS_ACQUISITIONS"],
};

export type MatchResult = {
  serviceId: string;
  serviceName: string;
  score: number; // 0-100
  matchedKeywords: string[];
  reasons: string[];
};

function containsTerm(text: string, term: string): boolean {
  const t = term.trim().toLowerCase();
  if (!t) return false;
  const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(text);
}

export function matchSignalToServices(signal: SignalLike, org: OrgLike | null, services: ServiceLike[]): MatchResult[] {
  const text = `${signal.title} ${signal.description ?? ""}`.toLowerCase();
  const results: MatchResult[] = [];
  for (const s of services) {
    const reasons: string[] = [];
    const matchedKeywords = s.triggerKeywords.filter((k) => containsTerm(text, k));
    let score = 0;
    if (matchedKeywords.length) {
      score += Math.min(50, 20 + matchedKeywords.length * 10);
      reasons.push(`Source text mentions trigger keywords: ${matchedKeywords.join(", ")}.`);
    }
    const affinity = CATEGORY_AFFINITY[s.name] ?? CATEGORY_AFFINITY[s.practice] ?? [];
    if (affinity.includes(signal.category)) {
      score += 30;
      reasons.push(`Signal category typically creates demand for ${s.name}.`);
    }
    const challengeHits = s.targetChallenges.filter((c) => c.split(/\s+/).filter((w) => w.length > 4).some((w) => containsTerm(text, w)));
    if (challengeHits.length) {
      score += 10;
      reasons.push(`Relates to target challenge(s): ${challengeHits.slice(0, 2).join("; ")}.`);
    }
    if (org?.sector && s.industries.some((i) => i.toLowerCase() === org.sector!.toLowerCase())) {
      score += 10;
      reasons.push(`${org.sector} is a relevant industry for this service.`);
    }
    score = Math.min(100, score);
    if (score >= 30) results.push({ serviceId: s.id, serviceName: s.name, score, matchedKeywords, reasons });
  }
  return results.sort((a, b) => b.score - a.score);
}

export type Assessment = {
  clientChallenge: string;
  whyConsultingSupport: string;
  relevantServices: string[];
  potentialOutcomes: string[];
  likelyStakeholders: string[];
  evidence: Array<{ statement: string; sourceUrl: string | null; publisher: string | null }>;
  assumptions: string[];
  recommendedNextStep: string;
};

const STATUS_CAVEAT: Record<string, string> = {
  CONFIRMED_PURCHASING: "An official procurement notice confirms the buyer intends to purchase services.",
  POTENTIAL_DEMAND: "The source reports a specific development; consulting demand is plausible but not confirmed.",
  UNVERIFIED_HYPOTHESIS: "This is a prospecting hypothesis. The need for external support has not been verified.",
};

/** Builds a conservative, evidence-referenced assessment without AI. */
export function ruleBasedAssessment(signal: SignalLike, org: OrgLike | null, service: ServiceLike, match: MatchResult): Assessment {
  const company = org?.name ?? "The organisation";
  return {
    clientChallenge: `${company}: ${signal.title}.${signal.description ? " " + truncate(signal.description, 280) : ""}`,
    whyConsultingSupport: `${STATUS_CAVEAT[signal.status] ?? ""} ${match.reasons.join(" ")}`.trim(),
    relevantServices: [service.name],
    potentialOutcomes: service.deliveryCapabilities.slice(0, 3).map((c) => `Support through ${c.charAt(0).toLowerCase() + c.slice(1)}`),
    likelyStakeholders: service.buyerPersonas.slice(0, 4),
    evidence: [
      {
        statement: signal.title,
        sourceUrl: signal.sourceUrl ?? null,
        publisher: signal.sourcePublisher ?? null,
      },
    ],
    assumptions: [
      "Fit is inferred from keywords and the signal category; the client's actual requirement is unknown.",
      "No information about incumbent advisers or internal capacity is available.",
      ...(service.approvedCredentials.length === 0 ? ["No approved credentials are recorded for this service; do not cite prior experience."] : []),
    ],
    recommendedNextStep:
      signal.status === "CONFIRMED_PURCHASING"
        ? "Review the official notice documents and deadlines, then hold a bid/no-bid discussion."
        : "Validate the development with further public research and identify the accountable executive before any outreach.",
  };
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
