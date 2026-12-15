import "server-only";
import { prisma } from "./db";
import { demoFilter } from "./settings";

export type RankedCompany = Awaited<ReturnType<typeof rankedCompanies>>[number];

/** Saved companies with their latest account-level score, highest first (unknown scores last). */
export async function rankedCompanies(limit = 10) {
  const demo = await demoFilter();
  const orgs = await prisma.organisation.findMany({
    where: { saved: true, ...demo },
    include: {
      owner: { select: { name: true } },
      leads: {
        where: { signalId: null },
        include: { scores: { orderBy: { createdAt: "desc" }, take: 1, include: { components: true } } },
      },
      signals: { where: { review: { not: "DISMISSED" } }, orderBy: [{ status: "asc" }, { publishedAt: "desc" }], take: 3 },
      pursuits: { where: { stage: { notIn: ["WON", "LOST"] } }, select: { id: true, nextAction: true, dueDate: true } },
    },
  });
  return orgs
    .map((o) => ({ org: o, score: o.leads[0]?.scores[0] ?? null }))
    .sort((a, b) => (b.score?.total ?? -1) - (a.score?.total ?? -1))
    .slice(0, limit);
}
