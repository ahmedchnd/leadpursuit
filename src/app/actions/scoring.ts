"use server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { runAction, str, optStr } from "@/lib/action-utils";
import { scoreLead } from "@/lib/scoring-service";
import { validateWeights } from "@/lib/scoring";
import { setSetting } from "@/lib/settings";
import { SECTORS } from "@/lib/constants";

export async function reviewScore(fd: FormData) {
  const leadId = str(fd, "leadId");
  return runAction(`/qualification?lead=${leadId}`, async () => {
    const user = await requirePermission("score:review");
    const decision = str(fd, "decision") as "CONFIRMED" | "DISMISSED";
    if (!["CONFIRMED", "DISMISSED"].includes(decision)) throw new Error("Invalid decision.");
    await prisma.leadScore.update({ where: { id: str(fd, "scoreId") }, data: { decision, comment: optStr(fd, "comment"), reviewedById: user.id } });
    await audit(user.id, `score.${decision.toLowerCase()}`, "LeadScore", str(fd, "scoreId"), { comment: optStr(fd, "comment") });
    return `Recommendation ${decision.toLowerCase()}.`;
  });
}

export async function rescoreLead(fd: FormData) {
  const leadId = str(fd, "leadId");
  return runAction(`/qualification?lead=${leadId}`, async () => {
    const user = await requirePermission("score:review");
    const s = await scoreLead(leadId);
    await audit(user.id, "score.compute", "Lead", leadId, { total: s.total });
    return `Rescored. ${s.summary}`;
  });
}

export async function saveWeights(fd: FormData) {
  return runAction("/settings/scoring", async () => {
    const user = await requirePermission("scoring:configure");
    const rows = await prisma.scoringWeight.findMany();
    const updated = rows.map((r) => ({ key: r.key, weight: Number(str(fd, r.key)) }));
    const err = validateWeights(updated);
    if (err) throw new Error(err);
    for (const u of updated) await prisma.scoringWeight.update({ where: { key: u.key }, data: { weight: u.weight } });
    await audit(user.id, "scoring.weights_update", "ScoringWeight", null, { weights: updated });
    return "Weights saved. Rescore leads to apply them (existing scores keep the weights they were computed with).";
  });
}

export async function saveIcp(fd: FormData) {
  return runAction("/settings/scoring", async () => {
    const user = await requirePermission("scoring:configure");
    const sectors = fd.getAll("sectors").map(String).filter((s) => (SECTORS as readonly string[]).includes(s));
    const min = str(fd, "minEmployees");
    const max = str(fd, "maxEmployees");
    const icp = {
      sectors,
      minEmployees: min ? Number(min) : null,
      maxEmployees: max ? Number(max) : null,
      countries: str(fd, "countries").split(",").map((s) => s.trim()).filter(Boolean),
    };
    if ((icp.minEmployees != null && isNaN(icp.minEmployees)) || (icp.maxEmployees != null && isNaN(icp.maxEmployees))) throw new Error("Employee limits must be numbers.");
    await setSetting("icp", icp);
    await audit(user.id, "scoring.icp_update", "AppSetting", "icp", icp);
    return "Ideal client profile saved.";
  });
}

export async function rescoreAll() {
  return runAction("/qualification", async () => {
    const user = await requirePermission("scoring:configure");
    const leads = await prisma.lead.findMany({ select: { id: true } });
    for (const l of leads) await scoreLead(l.id);
    await audit(user.id, "score.rescore_all", "Lead", null, { count: leads.length });
    return `Rescored ${leads.length} lead(s).`;
  });
}
