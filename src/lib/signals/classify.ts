// Deterministic rule-based signal classification. Used when AI is not configured,
// and as a guard-rail on AI output (status can never be upgraded beyond what the source supports).

export type Category =
  | "DIGITAL_TRANSFORMATION" | "AI_ADOPTION" | "CLOUD_MODERNISATION" | "ERP_TRANSFORMATION"
  | "MERGERS_ACQUISITIONS" | "SEPARATION_DIVESTMENT" | "RESTRUCTURING_COST" | "REGULATORY_CHANGE"
  | "CYBER_RESILIENCE" | "LEADERSHIP_APPOINTMENT" | "ORGANISATIONAL_EXPANSION" | "TECH_RECRUITMENT"
  | "PUBLIC_PROCUREMENT" | "OPERATIONAL_CHANGE" | "STRATEGIC_INVESTMENT" | "OTHER";

export type Status = "CONFIRMED_PURCHASING" | "POTENTIAL_DEMAND" | "UNVERIFIED_HYPOTHESIS";
export type Strength = "STRONG" | "MODERATE" | "WEAK";

const RULES: Array<{ category: Category; patterns: RegExp[]; personas: string[]; action: string }> = [
  { category: "AI_ADOPTION", patterns: [/\bartificial intelligence\b/i, /\bgenerative ai\b/i, /\bgen ?ai\b/i, /\bmachine learning\b/i, /\b(ai|llm)\b/],
    personas: ["Chief Data Officer", "CIO", "CTO"], action: "Research the stated AI ambitions and governance approach; identify the executive sponsor." },
  { category: "ERP_TRANSFORMATION", patterns: [/\berp\b/i, /\bs\/?4 ?hana\b/i, /\boracle fusion\b/i, /\bworkday\b/i, /\bdynamics 365\b/i, /finance system/i],
    personas: ["CFO", "CIO", "Finance Transformation Director"], action: "Confirm programme phase and system integrator; assess finance and change support needs." },
  { category: "CLOUD_MODERNISATION", patterns: [/\bcloud\b/i, /\bdata ?cent(re|er)\b/i, /\bmainframe\b/i, /\blegacy (system|platform|technology)/i, /\bmigrat(e|ion) to (aws|azure|google)/i],
    personas: ["CTO", "CIO", "Head of Infrastructure"], action: "Identify which platforms are in scope and the target timeline." },
  { category: "CYBER_RESILIENCE", patterns: [/\bcyber/i, /\bransomware\b/i, /\bdata breach\b/i, /\boperational resilience\b/i, /\bdora\b/i, /\bsecurity incident\b/i, /\bnis ?2\b/i],
    personas: ["CISO", "Chief Risk Officer", "CIO"], action: "Review public statements on resilience obligations; approach the CISO with a relevant point of view." },
  { category: "MERGERS_ACQUISITIONS", patterns: [/\bacqui(re|res|red|sition)\b/i, /\bmerger\b/i, /\btakeover\b/i, /\bintegration of\b/i, /\bagreed to buy\b/i],
    personas: ["CFO", "Corporate Development Director", "Integration Director"], action: "Assess integration scope (people, systems, operating model) and timing of completion." },
  { category: "SEPARATION_DIVESTMENT", patterns: [/\bdivest/i, /\bspin[- ]?off\b/i, /\bdemerg/i, /\bcarve[- ]?out\b/i, /\bsale of (its|the) .* (business|division|unit)/i],
    personas: ["CFO", "COO", "Separation Director"], action: "Establish TSA and separation timeline; identify separation programme lead." },
  { category: "RESTRUCTURING_COST", patterns: [/\brestructur/i, /\bcost[- ](saving|reduction|cutting)/i, /\bjob cuts\b/i, /\bredundanc/i, /\befficiency programme\b/i, /\bprofit warning\b/i],
    personas: ["CFO", "COO", "CEO"], action: "Quantify the stated savings target and identify where external support is typical." },
  { category: "REGULATORY_CHANGE", patterns: [/\bregulat/i, /\bconsumer duty\b/i, /\bfca\b/i, /\bpra\b/i, /\bofgem\b/i, /\bofwat\b/i, /\bcompliance\b/i, /\bbasel\b/i, /\bfine[ds]?\b/i],
    personas: ["Chief Risk Officer", "Chief Compliance Officer", "COO"], action: "Confirm the regulatory deadline and the firm's stated response." },
  { category: "LEADERSHIP_APPOINTMENT", patterns: [/\bappoint(s|ed|ment)\b/i, /\bnamed (as )?(new )?(chief|ceo|cfo|cio|cto)/i, /\bjoins as\b/i, /\bnew (chief|ceo|cfo|cio|cto|coo)\b/i],
    personas: ["Newly appointed executive"], action: "New leaders often review strategy in their first 100 days; prepare a congratulatory, insight-led approach." },
  { category: "PUBLIC_PROCUREMENT", patterns: [/\btender\b/i, /\bprocurement\b/i, /\bframework agreement\b/i, /\binvitation to tender\b/i, /\bcontract notice\b/i],
    personas: ["Procurement Lead", "Programme Director"], action: "Review the notice documents, deadlines and eligibility; decide bid/no-bid." },
  { category: "TECH_RECRUITMENT", patterns: [/\bhiring\b/i, /\brecruit(ing|ment) (of )?\d+/i, /\bnew jobs\b/i, /\btech hub\b/i, /\bengineering roles\b/i],
    personas: ["CTO", "HR Director"], action: "Check which capabilities are being built in-house versus sourced externally." },
  { category: "ORGANISATIONAL_EXPANSION", patterns: [/\bexpan(d|sion)\b/i, /\bnew (office|site|market|headquarters)\b/i, /\bopen(s|ing)? .* (stores|branches|sites)\b/i, /\binternational growth\b/i],
    personas: ["COO", "CEO", "Strategy Director"], action: "Understand the expansion plan and operational readiness challenges." },
  { category: "DIGITAL_TRANSFORMATION", patterns: [/\bdigital transformation\b/i, /\btransformation programme\b/i, /\bdigitis/i, /\bdigitiz/i, /\bmoderni[sz]ation\b/i],
    personas: ["CIO", "Chief Digital Officer", "Transformation Director"], action: "Identify the programme sponsor and current delivery partners." },
  { category: "STRATEGIC_INVESTMENT", patterns: [/\binvest(s|ing|ment)? (of )?£?\d/i, /\b£\d+(\.\d+)?\s?(m|bn|million|billion)\b/i, /\bcapital programme\b/i, /\bstrategic investment\b/i],
    personas: ["CFO", "CEO"], action: "Map the announced investment to programme workstreams where advisers typically support." },
  { category: "OPERATIONAL_CHANGE", patterns: [/\boutsourc/i, /\binsourc/i, /\boperating model\b/i, /\bsupply chain\b/i, /\bclosure of\b/i, /\brelocat/i],
    personas: ["COO", "Head of Operations"], action: "Establish what operational change is planned and its timeline." },
];

export function classifyText(title: string, description = ""): {
  category: Category;
  secondary: Category[];
  personas: string[];
  nextAction: string;
  matchedTerms: string[];
} {
  const text = `${title} ${description}`;
  const hits: Array<{ category: Category; count: number; terms: string[]; personas: string[]; action: string }> = [];
  for (const r of RULES) {
    const terms: string[] = [];
    for (const p of r.patterns) {
      const m = text.match(p);
      if (m) terms.push(m[0]);
    }
    if (terms.length) hits.push({ category: r.category, count: terms.length, terms, personas: r.personas, action: r.action });
  }
  // Title matches are weighted more heavily than description matches.
  hits.sort((a, b) => {
    const ta = RULES.find((r) => r.category === a.category)!.patterns.some((p) => p.test(title)) ? 1 : 0;
    const tb = RULES.find((r) => r.category === b.category)!.patterns.some((p) => p.test(title)) ? 1 : 0;
    return tb - ta || b.count - a.count;
  });
  if (!hits.length) {
    return { category: "OTHER", secondary: [], personas: [], nextAction: "Review manually to decide whether this development is relevant.", matchedTerms: [] };
  }
  return {
    category: hits[0].category,
    secondary: hits.slice(1, 3).map((h) => h.category),
    personas: hits[0].personas,
    nextAction: hits[0].action,
    matchedTerms: hits.flatMap((h) => h.terms),
  };
}

/**
 * Signal status rules (never infer a confirmed purchasing requirement from a general announcement):
 *  - CONFIRMED_PURCHASING only for an official procurement notice of an open / planned procurement.
 *  - POTENTIAL_DEMAND when the company itself announces a specific programme or event in a relevant category.
 *  - UNVERIFIED_HYPOTHESIS otherwise (aggregated news, register events, inferred need, user hypotheses).
 * Evidence strength describes how reliable the evidence of the *event* is, not the demand.
 */
export function deriveStatus(input: {
  isOfficialProcurementNotice?: boolean;
  isCompanyAnnouncement?: boolean;
  category: Category;
  sourceReliability: "official" | "reputable" | "aggregated" | "user";
}): { status: Status; strength: Strength } {
  const strength: Strength =
    input.sourceReliability === "official" ? "STRONG" : input.sourceReliability === "reputable" ? "MODERATE" : "WEAK";
  if (input.isOfficialProcurementNotice) return { status: "CONFIRMED_PURCHASING", strength: "STRONG" };
  if (input.isCompanyAnnouncement && input.category !== "OTHER") return { status: "POTENTIAL_DEMAND", strength };
  return { status: "UNVERIFIED_HYPOTHESIS", strength };
}

const STATUS_RANK: Record<Status, number> = { UNVERIFIED_HYPOTHESIS: 0, POTENTIAL_DEMAND: 1, CONFIRMED_PURCHASING: 2 };

/** AI may downgrade but never upgrade a signal status beyond the rule-derived ceiling. */
export function capStatus(proposed: Status, ceiling: Status): Status {
  return STATUS_RANK[proposed] <= STATUS_RANK[ceiling] ? proposed : ceiling;
}
