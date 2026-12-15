import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { runStructured } from "./ai/client";
import { BriefingAnalysisSchema, type BriefingAnalysis } from "./ai/schemas";
import { SIGNAL_CATEGORY_LABELS, SIGNAL_STATUS_LABELS } from "./constants";
import { getAllowInternalAi } from "./settings";

export type Fact = { statement: string; source: string; url: string | null; date: string | null };

const CATEGORY_CHALLENGE: Record<string, string> = {
  DIGITAL_TRANSFORMATION: "Delivering a digital transformation programme at pace while managing risk",
  AI_ADOPTION: "Scaling AI adoption responsibly, with appropriate governance and data foundations",
  CLOUD_MODERNISATION: "Modernising legacy infrastructure and migrating workloads safely",
  ERP_TRANSFORMATION: "Delivering an ERP / finance system change with business adoption",
  MERGERS_ACQUISITIONS: "Integrating an acquired or merged business and realising synergies",
  SEPARATION_DIVESTMENT: "Separating a business with minimal disruption (TSAs, systems, people)",
  RESTRUCTURING_COST: "Achieving announced cost reductions without damaging capability",
  REGULATORY_CHANGE: "Responding to regulatory requirements within deadlines",
  CYBER_RESILIENCE: "Strengthening cyber security and operational resilience",
  LEADERSHIP_APPOINTMENT: "A new leader setting direction and priorities",
  ORGANISATIONAL_EXPANSION: "Scaling operations to support expansion",
  TECH_RECRUITMENT: "Building technology capability and capacity",
  PUBLIC_PROCUREMENT: "Procuring external support for a defined requirement",
  OPERATIONAL_CHANGE: "Executing major operational change",
  STRATEGIC_INVESTMENT: "Mobilising and governing a significant investment programme",
};

/** Verified, source-attributed statements only. */
export async function collectFacts(organisationId: string): Promise<Fact[]> {
  const org = await prisma.organisation.findUniqueOrThrow({
    where: { id: organisationId },
    include: {
      identifiers: true,
      sources: { orderBy: { retrievedAt: "desc" }, take: 5 },
      signals: { where: { review: { not: "DISMISSED" } }, orderBy: [{ publishedAt: "desc" }], take: 12 },
      stakeholders: { where: { verified: true }, take: 10 },
      documents: { where: { classification: "PUBLIC" }, orderBy: { publishedAt: "desc" }, take: 8 },
    },
  });
  const facts: Fact[] = [];
  const ch = org.identifiers.find((i) => i.scheme === "COMPANIES_HOUSE");
  const chSource = org.sources.find((s) => s.providerKey === "companies-house");
  if (ch) {
    const url = chSource?.sourceUrl ?? null;
    const date = chSource?.retrievedAt.toISOString().slice(0, 10) ?? null;
    facts.push({ statement: `Registered with Companies House as company number ${ch.value}.`, source: "Companies House", url, date });
    if (org.companyStatus) facts.push({ statement: `Company status: ${org.companyStatus}.`, source: "Companies House", url, date });
    if (org.incorporationDate) facts.push({ statement: `Incorporated on ${org.incorporationDate.toISOString().slice(0, 10)}.`, source: "Companies House", url, date });
    if (org.sicCodes.length) facts.push({ statement: `SIC codes: ${org.sicCodes.join(", ")}.`, source: "Companies House", url, date });
    if (org.locality || org.postcode) facts.push({ statement: `Registered office: ${[org.locality, org.region, org.postcode].filter(Boolean).join(", ")}.`, source: "Companies House", url, date });
  }
  if (org.employeeCount != null) facts.push({ statement: `Employees: ${org.employeeCount.toLocaleString("en-GB")}.`, source: org.employeeCountSource ?? "User-entered", url: null, date: null });
  if (org.relationshipStatus !== "NEW_PROSPECT") facts.push({ statement: `Internal relationship status: ${org.relationshipStatus.replace(/_/g, " ").toLowerCase()}.`, source: "OpportunityIQ (internal)", url: null, date: null });
  for (const s of org.signals) {
    facts.push({
      statement: `${s.title}${s.statedValue ? ` — value ${s.statedValue}` : ""}${s.deadline ? ` — deadline ${s.deadline.toISOString().slice(0, 10)}` : ""} [${SIGNAL_STATUS_LABELS[s.status]}]`,
      source: s.sourcePublisher ?? s.providerKey,
      url: s.sourceUrl,
      date: (s.publishedAt ?? s.detectedAt).toISOString().slice(0, 10),
    });
  }
  for (const d of org.documents) facts.push({ statement: d.title, source: d.publisher ?? d.providerKey, url: d.url, date: d.publishedAt?.toISOString().slice(0, 10) ?? null });
  for (const st of org.stakeholders) facts.push({ statement: `${st.name ? st.name + " – " : ""}${st.roleTitle}`, source: st.verificationSource ?? "Verified", url: st.sourceUrl, date: null });
  if (org.strategyNotes) facts.push({ statement: org.strategyNotes, source: "User-recorded research notes", url: null, date: org.updatedAt.toISOString().slice(0, 10) });
  return facts;
}

export async function ruleBasedAnalysis(organisationId: string): Promise<BriefingAnalysis> {
  const org = await prisma.organisation.findUniqueOrThrow({
    where: { id: organisationId },
    include: { signals: { where: { review: { not: "DISMISSED" } }, include: { matches: { where: { decision: { not: "DISMISSED" } }, include: { service: true } } } } },
  });
  const cats = [...new Set(org.signals.map((s) => s.category))].filter((c) => c !== "OTHER");
  const matches = org.signals.flatMap((s) => s.matches).sort((a, b) => b.matchScore - a.matchScore);
  const services = [...new Map(matches.map((m) => [m.service.name, m])).values()].slice(0, 3);
  const personas = [...new Set([...org.signals.flatMap((s) => s.suggestedPersonas), ...services.flatMap((m) => m.service.buyerPersonas)])].slice(0, 6);
  const confirmed = org.signals.find((s) => s.status === "CONFIRMED_PURCHASING");
  const recent = org.signals.filter((s) => s.publishedAt).sort((a, b) => b.publishedAt!.getTime() - a.publishedAt!.getTime())[0];
  return {
    potentialChallenges: cats.slice(0, 4).map((c) => ({
      challenge: CATEGORY_CHALLENGE[c] ?? SIGNAL_CATEGORY_LABELS[c],
      basis: `Inferred from ${org.signals.filter((s) => s.category === c).length} ${SIGNAL_CATEGORY_LABELS[c].toLowerCase()} signal(s).`,
    })),
    serviceAlignment: services.map((m) => ({ service: m.service.name, rationale: `Matched at ${m.matchScore}/100${m.matchedKeywords.length ? ` on: ${m.matchedKeywords.join(", ")}` : ""}.` })),
    stakeholderRoles: personas,
    engagementStrategy: org.restricted || org.relationshipStatus === "RESTRICTED"
      ? "Account is restricted. Do not approach without clearance from the account owner."
      : org.relationshipStatus === "EXISTING_CLIENT"
        ? "Existing client: agree an approach with the account owner, then introduce the relevant practice through the existing relationship."
        : confirmed
          ? "A confirmed procurement exists: review notice documents, decide bid/no-bid, and respect any procurement communication rules."
          : "Validate the hypotheses through further public research, map the accountable executive, then seek a warm introduction before any cold approach.",
    whyNow: confirmed?.deadline
      ? `Procurement deadline ${confirmed.deadline.toISOString().slice(0, 10)}.`
      : recent
        ? `Most recent development published ${recent.publishedAt!.toISOString().slice(0, 10)}.`
        : "No dated developments recorded — timing is unknown.",
    openQuestions: [
      "Who is the accountable executive sponsor?",
      "Which advisers or integrators are already engaged?",
      "What budget and timeline have been publicly committed?",
    ],
  };
}

export async function generateBriefing(organisationId: string, userId: string | null) {
  const org = await prisma.organisation.findUniqueOrThrow({ where: { id: organisationId } });
  const facts = await collectFacts(organisationId);
  const services = await prisma.serviceOffering.findMany({ where: { active: true }, select: { name: true, description: true, targetChallenges: true, buyerPersonas: true } });
  const allowInternal = await getAllowInternalAi();
  const internalDocs = allowInternal
    ? await prisma.researchDocument.findMany({ where: { organisationId, classification: "INTERNAL" }, select: { title: true, excerpt: true } })
    : [];

  let analysis: BriefingAnalysis;
  let generatedBy: "AI" | "RULES" = "RULES";
  let model: string | null = null;
  let aiNote: string | null = null;
  const ai = await runStructured(
    BriefingAnalysisSchema,
    "Produce the analysis section of a one-page executive briefing on this company for a consulting partner. " +
      "Base every point on the facts provided and state the basis. Map challenges to the firm's services only where justified. " +
      "Stakeholder roles must be job titles, not names. Do not repeat the facts verbatim and do not cite credentials or past work.",
    { company: { name: org.name, sector: org.sector }, verifiedFacts: facts, firmServices: services, internalNotes: internalDocs },
    3000,
  );
  if (ai.ok) {
    analysis = ai.data;
    generatedBy = "AI";
    model = ai.model;
  } else {
    analysis = await ruleBasedAnalysis(organisationId);
    aiNote = ai.reason === "NOT_CONFIGURED" ? null : ai.message;
  }
  const briefing = await prisma.companyBriefing.create({
    data: {
      organisationId,
      generatedBy,
      model,
      facts: facts as unknown as Prisma.InputJsonValue,
      analysis: { ...analysis, aiNote } as unknown as Prisma.InputJsonValue,
      createdById: userId,
    },
  });
  await prisma.researchNote.create({ data: { organisationId, userId, action: "Briefing generated", detail: `${generatedBy === "AI" ? "AI" : "Rule-based"} analysis; ${facts.length} verified facts.` } });
  return briefing;
}
