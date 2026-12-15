import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { computeScore } from "./scoring";
import { getIcp, getWeights } from "./settings";

export async function ensureLead(organisationId: string, userId: string | null, signalId?: string | null) {
  const existing = await prisma.lead.findFirst({ where: { organisationId, signalId: signalId ?? null } });
  if (existing) return existing;
  const org = await prisma.organisation.findUniqueOrThrow({ where: { id: organisationId } });
  const signal = signalId ? await prisma.signal.findUnique({ where: { id: signalId } }) : null;
  return prisma.lead.create({
    data: { organisationId, signalId: signalId ?? null, title: signal ? `${org.name}: ${signal.title}` : `${org.name} – account qualification`, createdById: userId },
  });
}

/** Computes an explainable score from current data and stores it with its components and weight snapshot. */
export async function scoreLead(leadId: string) {
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
  const org = await prisma.organisation.findUniqueOrThrow({
    where: { id: lead.organisationId },
    include: {
      signals: { include: { matches: { where: { decision: { not: "DISMISSED" } }, include: { service: true } } } },
      relationships: true,
      stakeholders: { where: { verified: true }, select: { id: true } },
    },
  });
  const signals = lead.signalId ? org.signals.filter((s) => s.id === lead.signalId) : org.signals;
  const [icp, weights, catalogueSize] = await Promise.all([getIcp(), getWeights(), prisma.serviceOffering.count({ where: { active: true } })]);
  const matches = signals.filter((s) => s.review !== "DISMISSED").flatMap((s) => s.matches);
  const best = matches.sort((a, b) => b.matchScore - a.matchScore)[0];

  const result = computeScore({
    org: {
      sector: org.sector,
      employeeCount: org.employeeCount,
      companyStatus: org.companyStatus,
      country: org.country,
      relationshipStatus: org.relationshipStatus,
      restricted: org.restricted,
    },
    signals: signals.map((s) => ({ status: s.status, evidenceStrength: s.evidenceStrength, review: s.review, publishedAt: s.publishedAt, eventDate: s.eventDate, detectedAt: s.detectedAt, deadline: s.deadline, title: s.title })),
    bestServiceMatch: best ? { score: best.matchScore, serviceName: best.service.name } : null,
    serviceCatalogueSize: catalogueSize,
    relationships: org.relationships.map((r) => ({ strength: r.strength, type: r.type })),
    verifiedStakeholders: org.stakeholders.length,
    icp,
    weights,
  });

  return prisma.leadScore.create({
    data: {
      leadId,
      total: result.total,
      attractiveness: result.attractiveness,
      confidence: result.confidence,
      weightsSnapshot: weights as unknown as Prisma.InputJsonValue,
      summary: result.summary,
      generatedBy: "RULES",
      components: {
        create: result.components.map((c) => ({
          key: c.key,
          label: c.label,
          weight: c.weight,
          score: c.score,
          known: c.known,
          explanation: c.explanation,
          evidence: c.evidence as Prisma.InputJsonValue,
        })),
      },
    },
    include: { components: true },
  });
}

export async function scoreOrganisation(organisationId: string, userId: string | null) {
  const lead = await ensureLead(organisationId, userId);
  return scoreLead(lead.id);
}

export async function latestScoreFor(organisationId: string) {
  return prisma.leadScore.findFirst({
    where: { lead: { organisationId, signalId: null } },
    orderBy: { createdAt: "desc" },
    include: { components: true },
  });
}
