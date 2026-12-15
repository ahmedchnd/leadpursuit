// Shared reference data. Pure module (safe for client and server).

export const SECTORS = [
  "Financial Services",
  "Retail",
  "Consumer Goods",
  "Technology",
  "Telecommunications",
  "Energy",
  "Utilities",
  "Manufacturing",
  "Healthcare",
  "Life Sciences",
  "Transport",
  "Public Sector",
  "Professional Services",
] as const;
export type Sector = (typeof SECTORS)[number];

/**
 * UK SIC 2007 codes used to discover companies by sector through the Companies House
 * advanced search. Codes are official SIC 2007 sub-classes; the mapping is a
 * reasonable starting point that administrators can extend.
 */
export const SECTOR_SIC_CODES: Record<Sector, string[]> = {
  "Financial Services": ["64191", "64192", "64205", "64209", "64301", "64302", "64303", "64304", "64305", "64306", "64910", "64921", "64922", "64929", "64991", "64992", "64999", "65110", "65120", "65201", "65202", "65300", "66110", "66120", "66190", "66210", "66220", "66290", "66300"],
  Retail: ["47110", "47190", "47710", "47721", "47722", "47910", "47990"],
  "Consumer Goods": ["10890", "11070", "14190", "15200", "20420", "27510", "31090", "32300", "32400", "46420", "46450"],
  Technology: ["58210", "58290", "62011", "62012", "62020", "62030", "62090", "63110", "63120"],
  Telecommunications: ["61100", "61200", "61300", "61900"],
  Energy: ["06100", "06200", "09100", "19201", "35110", "35120", "35130", "35140", "35210", "35220", "35230"],
  Utilities: ["35300", "36000", "37000", "38110", "38210", "38320"],
  Manufacturing: ["20590", "22290", "25990", "26110", "27900", "28290", "28990", "29100", "30300", "32990"],
  Healthcare: ["86101", "86102", "86210", "86220", "86900", "87100", "87300"],
  "Life Sciences": ["21100", "21200", "72110", "72190", "26600", "32500"],
  Transport: ["49100", "49200", "49410", "50200", "51101", "51210", "52101", "52211", "52220", "52230", "53100"],
  "Public Sector": ["84110", "84120", "84130", "84210", "84220", "84230", "84240", "85421"],
  "Professional Services": ["69101", "69102", "69201", "69202", "70210", "70221", "70229", "71121", "73110", "74909", "78100"],
};

export function sectorForSic(codes: string[]): Sector | null {
  for (const s of SECTORS) {
    if (codes.some((c) => SECTOR_SIC_CODES[s].includes(c))) return s;
  }
  return null;
}

export const UK_REGIONS = [
  "United Kingdom",
  "England",
  "Scotland",
  "Wales",
  "Northern Ireland",
  "London",
  "South East",
  "South West",
  "East of England",
  "East Midlands",
  "West Midlands",
  "Yorkshire and the Humber",
  "North West",
  "North East",
] as const;

export const EMPLOYEE_BANDS = [
  { label: "1–49", min: 1, max: 49 },
  { label: "50–249", min: 50, max: 249 },
  { label: "250–999", min: 250, max: 999 },
  { label: "1,000–4,999", min: 1000, max: 4999 },
  { label: "5,000+", min: 5000, max: null },
] as const;

export const REVENUE_BANDS = ["< £10m", "£10m–£50m", "£50m–£250m", "£250m–£1bn", "£1bn+"] as const;

export const BUYER_PERSONAS = [
  "CEO",
  "CFO",
  "CIO",
  "CTO",
  "CDO / Chief Data Officer",
  "CISO",
  "COO",
  "Chief Risk Officer",
  "Transformation Director",
  "Head of IT",
  "Programme Director",
  "Procurement Lead",
  "HR Director",
  "Head of Operations",
  "Corporate Development Director",
] as const;

export const STRATEGIC_CHALLENGES = [
  "Legacy technology modernisation",
  "Cost reduction",
  "Regulatory compliance",
  "Cyber and operational resilience",
  "Data and AI adoption",
  "Post-merger integration",
  "Business separation",
  "Growth and expansion",
  "Customer experience",
  "Finance function transformation",
  "Operating model redesign",
  "ERP replacement",
] as const;

export const SIGNAL_CATEGORY_LABELS: Record<string, string> = {
  DIGITAL_TRANSFORMATION: "Digital transformation",
  AI_ADOPTION: "AI investment & adoption",
  CLOUD_MODERNISATION: "Cloud & infrastructure modernisation",
  ERP_TRANSFORMATION: "ERP transformation",
  MERGERS_ACQUISITIONS: "Acquisitions, mergers & integration",
  SEPARATION_DIVESTMENT: "Separation & divestment",
  RESTRUCTURING_COST: "Restructuring & cost reduction",
  REGULATORY_CHANGE: "Regulatory change",
  CYBER_RESILIENCE: "Cybersecurity & operational resilience",
  LEADERSHIP_APPOINTMENT: "Senior leadership appointment",
  ORGANISATIONAL_EXPANSION: "Organisational expansion",
  TECH_RECRUITMENT: "Technology recruitment",
  PUBLIC_PROCUREMENT: "Public procurement & tenders",
  OPERATIONAL_CHANGE: "Major operational change",
  STRATEGIC_INVESTMENT: "Announced strategic investment",
  OTHER: "Other",
};

export const SIGNAL_STATUS_LABELS: Record<string, string> = {
  CONFIRMED_PURCHASING: "Confirmed purchasing opportunity",
  POTENTIAL_DEMAND: "Potential consulting demand",
  UNVERIFIED_HYPOTHESIS: "Unverified prospecting hypothesis",
};

export const EVIDENCE_LABELS: Record<string, string> = {
  STRONG: "Strong",
  MODERATE: "Moderate",
  WEAK: "Weak",
};

export const PURSUIT_STAGES = [
  "DISCOVERED",
  "RESEARCHING",
  "QUALIFIED",
  "CONTACT_STRATEGY",
  "OUTREACH",
  "MEETING",
  "ACTIVE_OPPORTUNITY",
  "PROPOSAL",
  "WON",
  "LOST",
] as const;

export const STAGE_LABELS: Record<string, string> = {
  DISCOVERED: "Discovered",
  RESEARCHING: "Researching",
  QUALIFIED: "Qualified",
  CONTACT_STRATEGY: "Contact Strategy",
  OUTREACH: "Outreach",
  MEETING: "Meeting",
  ACTIVE_OPPORTUNITY: "Active Opportunity",
  PROPOSAL: "Proposal",
  WON: "Won",
  LOST: "Lost",
};

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export const OUTREACH_TYPE_LABELS: Record<string, string> = {
  LINKEDIN_CONNECTION: "LinkedIn connection message",
  INITIAL_EMAIL: "Initial business email",
  WARM_INTRO_REQUEST: "Warm introduction request",
  MEETING_INVITATION: "Meeting invitation",
  FOLLOW_UP_EMAIL: "Follow-up email",
  EXECUTIVE_BRIEFING: "Executive briefing",
  DISCOVERY_QUESTIONS: "Discovery questions",
  VALUE_PROPOSITION: "Initial value proposition",
};

export const RELATIONSHIP_LABELS: Record<string, string> = {
  NEW_PROSPECT: "New prospect",
  EXISTING_CLIENT: "Existing client",
  FORMER_CLIENT: "Former client",
  RESTRICTED: "Restricted",
};

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administrator",
  PARTNER: "Partner / Director",
  BD_MANAGER: "BD / Account Manager",
  ANALYST: "Research Analyst",
  VIEWER: "Viewer",
};

export function humanize(value: string | null | undefined): string {
  if (!value) return "—";
  return value
    .toLowerCase()
    .split("_")
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}
