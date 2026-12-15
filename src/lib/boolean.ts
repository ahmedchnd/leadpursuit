// LinkedIn Boolean search generator. Pure module — generates query strings only.
// OpportunityIQ never runs searches on LinkedIn, scrapes LinkedIn, or claims to have LinkedIn results.

export type BooleanInputs = {
  industry: string;
  location: string;
  functions: string[];
  seniority: string[];
  preferredTitles: string[];
  alternativeTitles: string[];
  keywords: string[];
  excludedRoles: string[];
  service: string;
};

export type BooleanQuery = {
  key: "broad" | "executive" | "budget" | "sponsor" | "technical";
  label: string;
  query: string;
  intent: string;
  linkedinUrl: string;
  locationNote: string;
  valid: boolean;
  issues: string[];
};

const INDUSTRY_TERMS: Record<string, string[]> = {
  "Financial Services": ["financial services", "banking", "bank", "insurance", "asset management", "wealth management", "payments", "fintech"],
  Retail: ["retail", "ecommerce", "omnichannel", "grocery"],
  "Consumer Goods": ["consumer goods", "FMCG", "CPG", "consumer products"],
  Technology: ["technology", "software", "SaaS"],
  Telecommunications: ["telecommunications", "telecoms", "telco", "mobile network"],
  Energy: ["energy", "oil and gas", "renewables", "power generation"],
  Utilities: ["utilities", "water", "energy networks", "distribution network"],
  Manufacturing: ["manufacturing", "industrial", "engineering", "supply chain"],
  Healthcare: ["healthcare", "NHS", "health services", "hospital"],
  "Life Sciences": ["life sciences", "pharmaceutical", "biotech", "medtech"],
  Transport: ["transport", "rail", "logistics", "aviation"],
  "Public Sector": ["public sector", "government", "local authority", "central government"],
  "Professional Services": ["professional services", "legal", "accountancy", "advisory"],
};

type ServicePreset = {
  functions: string[];
  executive: string[];
  budget: string[];
  sponsor: string[];
  technical: string[];
  keywords: string[];
};

const SERVICE_PRESETS: Record<string, ServicePreset> = {
  "Technology Transformation": {
    functions: ["technology", "IT", "digital"],
    executive: ["CIO", "Chief Information Officer", "CTO", "Chief Technology Officer", "Chief Digital Officer"],
    budget: ["IT Director", "Director of Technology", "Head of IT", "Technology Director", "VP Technology"],
    sponsor: ["Transformation Director", "Head of Transformation", "Programme Director", "Change Director", "Director of Change"],
    technical: ["Enterprise Architect", "Head of Architecture", "Chief Architect", "Head of Engineering", "Head of Infrastructure"],
    keywords: ["transformation", "modernisation", "digital"],
  },
  "Data & AI": {
    functions: ["data", "analytics", "AI"],
    executive: ["Chief Data Officer", "CDO", "Chief Analytics Officer", "Chief AI Officer", "CIO", "Chief Information Officer"],
    budget: ["Head of Data", "Director of Data", "Data Director", "Head of Analytics", "Director of Analytics"],
    sponsor: ["Head of AI", "Director of AI", "Data Transformation Director", "Head of Data Strategy", "Programme Director"],
    technical: ["Head of Data Engineering", "Data Architect", "Head of Data Science", "Lead Data Scientist", "Head of Machine Learning"],
    keywords: ["AI", "machine learning", "data platform", "analytics"],
  },
  Cybersecurity: {
    functions: ["security", "cyber", "risk"],
    executive: ["CISO", "Chief Information Security Officer", "Chief Security Officer", "CIO", "Chief Risk Officer"],
    budget: ["Head of Information Security", "Head of Cyber Security", "Director of Security", "Head of IT Risk"],
    sponsor: ["Head of Operational Resilience", "Security Programme Director", "Head of Technology Risk", "Cyber Transformation Lead"],
    technical: ["Security Architect", "Head of Security Operations", "Head of Security Engineering", "Head of Identity"],
    keywords: ["cyber", "operational resilience", "security"],
  },
  "Business Transformation": {
    functions: ["strategy", "transformation", "operations"],
    executive: ["CEO", "Chief Executive Officer", "COO", "Chief Operating Officer", "Chief Transformation Officer"],
    budget: ["Strategy Director", "Director of Strategy", "Operations Director", "Managing Director"],
    sponsor: ["Transformation Director", "Head of Transformation", "Change Director", "Programme Director", "Head of Strategy"],
    technical: ["Head of Business Architecture", "Business Architect", "Head of PMO", "Head of Change"],
    keywords: ["transformation", "operating model", "change"],
  },
  "Operational Improvement": {
    functions: ["operations", "supply chain", "procurement"],
    executive: ["COO", "Chief Operating Officer", "Chief Supply Chain Officer"],
    budget: ["Operations Director", "Director of Operations", "Head of Operations", "Supply Chain Director", "Procurement Director"],
    sponsor: ["Head of Continuous Improvement", "Operational Excellence Director", "Head of Lean", "Programme Director"],
    technical: ["Continuous Improvement Manager", "Head of Process Excellence", "Head of Operational Excellence"],
    keywords: ["operational excellence", "efficiency", "cost reduction"],
  },
  Deals: {
    functions: ["corporate development", "M&A", "strategy"],
    executive: ["CEO", "Chief Executive Officer", "CFO", "Chief Financial Officer", "Chief Strategy Officer"],
    budget: ["Corporate Development Director", "Director of Corporate Development", "Head of M&A", "Group Strategy Director"],
    sponsor: ["Integration Director", "Head of Integration", "Separation Director", "Head of Post-Merger Integration"],
    technical: ["Head of Corporate Finance", "M&A Manager", "Head of Financial Planning"],
    keywords: ["acquisition", "merger", "integration", "divestment"],
  },
  "Finance Transformation": {
    functions: ["finance"],
    executive: ["CFO", "Chief Financial Officer", "Group Finance Director", "Finance Director"],
    budget: ["Finance Director", "Financial Controller", "Group Financial Controller", "Director of Finance"],
    sponsor: ["Finance Transformation Director", "Head of Finance Transformation", "Head of Finance Change", "Programme Director"],
    technical: ["Head of Finance Systems", "ERP Lead", "Head of Financial Reporting", "Finance Systems Director"],
    keywords: ["finance transformation", "ERP", "close", "reporting"],
  },
};

const DEFAULT_EXCLUSIONS = ["recruiter", "recruitment", "talent acquisition", "intern", "student", "assistant", "sales"];

export function availableServicePresets(): string[] {
  return Object.keys(SERVICE_PRESETS);
}

export function presetFor(service: string): ServicePreset {
  return (
    SERVICE_PRESETS[service] ?? {
      functions: [],
      executive: ["Chief Executive Officer", "CEO", "COO", "Chief Operating Officer"],
      budget: ["Director", "Head of"],
      sponsor: ["Transformation Director", "Programme Director", "Head of Transformation"],
      technical: ["Enterprise Architect", "Head of Engineering"],
      keywords: [],
    }
  );
}

/** Quotes a term when it is multi-word or contains special characters. Strips characters LinkedIn ignores. */
export function quote(term: string): string {
  const t = term.replace(/["()]/g, "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (/^(AND|OR|NOT)$/i.test(t)) return `"${t}"`;
  return /[\s\-&/.,']/.test(t) ? `"${t}"` : t;
}

function uniq(terms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of terms) {
    const clean = t.replace(/["()]/g, "").replace(/\s+/g, " ").trim();
    const k = clean.toLowerCase();
    if (clean && !seen.has(k)) {
      seen.add(k);
      out.push(clean);
    }
  }
  return out;
}

export function orGroup(terms: string[]): string {
  const q = uniq(terms).map(quote).filter(Boolean);
  if (!q.length) return "";
  return q.length === 1 ? q[0] : `(${q.join(" OR ")})`;
}

function combine(includes: string[], excludes: string[]): string {
  const parts = includes.filter(Boolean);
  let q = parts.join(" AND ");
  const ex = orGroup(excludes);
  if (q && ex) q += ` NOT ${ex}`;
  return q;
}

export function linkedinSearchUrl(query: string): string {
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(query)}`;
}

/** Validates LinkedIn Boolean syntax: balanced quotes/parentheses, operator placement, uppercase operators. */
export function validateBoolean(query: string): string[] {
  const issues: string[] = [];
  if (!query.trim()) return ["Query is empty."];
  const quotes = (query.match(/"/g) ?? []).length;
  if (quotes % 2 !== 0) issues.push("Unbalanced quotation marks.");
  // strip quoted phrases before structural checks
  const stripped = query.replace(/"[^"]*"/g, "TERM");
  let depth = 0;
  for (const ch of stripped) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth < 0) break;
  }
  if (depth !== 0) issues.push("Unbalanced parentheses.");
  if (/\(\s*\)/.test(stripped)) issues.push("Empty group.");
  if (/\b(and|or|not)\b/.test(stripped)) issues.push("Boolean operators must be uppercase (AND, OR, NOT).");
  if (/^\s*(AND|OR)\b/.test(stripped) || /\b(AND|OR|NOT)\s*$/.test(stripped)) issues.push("Query starts or ends with an operator.");
  if (/\b(AND|OR|NOT)\s+(AND|OR)\b/.test(stripped)) issues.push("Consecutive operators.");
  if (/\(\s*(AND|OR)\b|\b(AND|OR|NOT)\s*\)/.test(stripped)) issues.push("Operator adjacent to a parenthesis.");
  if (query.length > 1500) issues.push("Query is long; LinkedIn may truncate very long Boolean strings.");
  return issues;
}

export function generateBooleanQueries(input: BooleanInputs): BooleanQuery[] {
  const preset = presetFor(input.service);
  const industry = orGroup([input.industry, ...(INDUSTRY_TERMS[input.industry] ?? [])].filter(Boolean));
  const functions = orGroup([...input.functions, ...(input.functions.length ? [] : preset.functions)]);
  const keywords = orGroup([...input.keywords, ...preset.keywords]);
  const userTitles = [...input.preferredTitles, ...input.alternativeTitles];
  const seniorityTerms = input.seniority.length ? input.seniority : ["Director", "Head of", "Chief", "VP"];
  const exclusions = uniq([...DEFAULT_EXCLUSIONS, ...input.excludedRoles]);
  const locationNote = input.location
    ? `Apply LinkedIn's Location filter for “${input.location}”. Location is a filter, not a Boolean keyword — adding it to the keywords would match profile text, not where people are based.`
    : "No location set — add LinkedIn's Location filter as needed.";

  const defs: Array<Omit<BooleanQuery, "linkedinUrl" | "valid" | "issues" | "locationNote">> = [
    {
      key: "broad",
      label: "A. Broad market discovery",
      query: combine([industry, functions || keywords, orGroup(seniorityTerms)], exclusions),
      intent:
        `Maps the wider ${input.industry || "target"} market: senior people (${seniorityTerms.join(", ")}) working in the relevant functions. ` +
        "Use it to understand market size and organisational structures before narrowing down.",
    },
    {
      key: "executive",
      label: "B. Executive decision-makers",
      query: combine([orGroup([...preset.executive, ...input.preferredTitles]), industry], exclusions),
      intent:
        `Targets C-suite and executive owners who typically sign off ${input.service || "consulting"} engagements. ` +
        "These are the final decision-makers; approach with an executive-level, insight-led message.",
    },
    {
      key: "budget",
      label: "C. Budget holders",
      query: combine([orGroup([...preset.budget, ...input.alternativeTitles]), industry], [...exclusions, "former"]),
      intent:
        "Targets directors and functional heads who usually own the operating or change budget for this area. " +
        "They often shape scope and procurement route even when an executive signs off.",
    },
    {
      key: "sponsor",
      label: "D. Transformation / programme sponsors",
      query: combine([orGroup(preset.sponsor), keywords || functions, industry], exclusions),
      intent:
        "Finds people running or sponsoring change programmes. Combining sponsor titles with programme keywords " +
        "surfaces those whose profiles mention active transformation — a stronger indicator of near-term need.",
    },
    {
      key: "technical",
      label: "E. Technical influencers",
      query: combine([orGroup([...preset.technical, ...userTitles.filter((t) => /architect|engineer|lead|manager/i.test(t))]), industry], exclusions),
      intent:
        "Targets architects and senior practitioners who influence solution choice and evaluate advisers. " +
        "Useful for insight sharing and understanding requirements; rarely the buyer.",
    },
  ];

  return defs.map((d) => {
    const issues = validateBoolean(d.query);
    return { ...d, linkedinUrl: linkedinSearchUrl(d.query), valid: issues.length === 0, issues, locationNote };
  });
}
