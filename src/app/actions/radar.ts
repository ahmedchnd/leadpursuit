"use server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { runAction, str, optStr, optInt } from "@/lib/action-utils";
import { runMonitoredSource, aiClassify } from "@/lib/signals/ingest";
import { getProvider } from "@/lib/providers/registry";
import { runStructured } from "@/lib/ai/client";
import { AssessmentSchema } from "@/lib/ai/schemas";
import { capStatus, type Status } from "@/lib/signals/classify";
import { ensureLead, scoreLead, scoreOrganisation } from "@/lib/scoring-service";
import { findExistingOrganisation } from "@/lib/companies";

export async function addMonitoredSource(fd: FormData) {
  const back = str(fd, "back") || "/radar/sources";
  return runAction(back, async () => {
    const user = await requirePermission("signal:ingest");
    const providerKey = str(fd, "providerKey");
    const def = getProvider(providerKey);
    if (!def?.monitorable) throw new Error("Choose a provider that supports monitoring.");
    let query = str(fd, "query");
    const organisationId = optStr(fd, "organisationId");
    if (providerKey === "find-a-tender") {
      const keywords = query.split(",").map((s) => s.trim()).filter(Boolean);
      const cpv = str(fd, "cpv").split(",").map((s) => s.trim()).filter(Boolean);
      query = JSON.stringify({ keywords, cpvPrefixes: cpv, lookbackDays: optInt(fd, "lookbackDays") ?? 7 });
    }
    if (providerKey === "rss-feed" && !/^https:\/\//i.test(query)) throw new Error("Feed URL must start with https://");
    if (providerKey === "news-gdelt" && !query && !organisationId) throw new Error("Enter a search query or link the monitor to a company.");
    if (providerKey === "companies-house" && !organisationId) throw new Error("Companies House monitors must be linked to a company.");
    const interval = Math.max(60, optInt(fd, "intervalMinutes") ?? 1440);
    const s = await prisma.monitoredSource.create({
      data: { providerKey, label: str(fd, "label") || `${def.name}${query ? `: ${query.slice(0, 60)}` : ""}`, query, organisationId, intervalMinutes: interval },
    });
    await audit(user.id, "monitor.create", "MonitoredSource", s.id, { providerKey });
    return "Monitored source added. It will run on the next worker cycle, or use Run now.";
  });
}

export async function runSourceNow(fd: FormData) {
  const back = str(fd, "back") || "/radar/sources";
  return runAction(back, async () => {
    const user = await requirePermission("signal:ingest");
    const r = await runMonitoredSource(str(fd, "id"), "MANUAL");
    await audit(user.id, "monitor.run", "MonitoredSource", str(fd, "id"), { status: r.status });
    if (r.status === "FAILED" || r.status === "SKIPPED") throw new Error(`Run ${r.status.toLowerCase()}: ${r.error}`);
    return `Run complete: ${r.itemsFetched ?? 0} fetched, ${r.itemsCreated ?? 0} new signal(s), ${r.itemsDuplicate ?? 0} duplicate(s).`;
  });
}

export async function toggleSource(fd: FormData) {
  return runAction("/radar/sources", async () => {
    const user = await requirePermission("signal:ingest");
    const s = await prisma.monitoredSource.findUniqueOrThrow({ where: { id: str(fd, "id") } });
    await prisma.monitoredSource.update({ where: { id: s.id }, data: { enabled: !s.enabled } });
    await audit(user.id, s.enabled ? "monitor.disable" : "monitor.enable", "MonitoredSource", s.id);
    return s.enabled ? "Monitoring paused." : "Monitoring resumed.";
  });
}

export async function deleteSource(fd: FormData) {
  return runAction("/radar/sources", async () => {
    const user = await requirePermission("signal:ingest");
    await prisma.monitoredSource.delete({ where: { id: str(fd, "id") } });
    await audit(user.id, "monitor.delete", "MonitoredSource", str(fd, "id"));
    return "Monitored source deleted.";
  });
}

export async function reviewSignal(fd: FormData) {
  const id = str(fd, "id");
  return runAction(str(fd, "back") || `/radar/${id}`, async () => {
    const user = await requirePermission("signal:review");
    const decision = str(fd, "decision") as "CONFIRMED" | "DISMISSED" | "PENDING";
    if (!["CONFIRMED", "DISMISSED", "PENDING"].includes(decision)) throw new Error("Invalid decision.");
    const s = await prisma.signal.update({ where: { id }, data: { review: decision, reviewComment: optStr(fd, "comment") } });
    await audit(user.id, `signal.${decision.toLowerCase()}`, "Signal", id, { comment: optStr(fd, "comment") });
    if (s.organisationId) await scoreOrganisation(s.organisationId, user.id);
    return decision === "DISMISSED" ? "Signal dismissed and excluded from scoring." : decision === "CONFIRMED" ? "Signal confirmed." : "Review reset.";
  });
}

export async function reviewMatch(fd: FormData) {
  const id = str(fd, "id");
  const back = str(fd, "back");
  return runAction(back, async () => {
    const user = await requirePermission("signal:review");
    const decision = str(fd, "decision") as "CONFIRMED" | "DISMISSED";
    if (!["CONFIRMED", "DISMISSED"].includes(decision)) throw new Error("Invalid decision.");
    const m = await prisma.opportunityServiceMatch.update({
      where: { id },
      data: { decision, comment: optStr(fd, "comment"), reviewedById: user.id },
      include: { signal: true },
    });
    await audit(user.id, `match.${decision.toLowerCase()}`, "OpportunityServiceMatch", id, { comment: optStr(fd, "comment") });
    if (m.signal.organisationId) await scoreOrganisation(m.signal.organisationId, user.id);
    return `Service match ${decision.toLowerCase()}.`;
  });
}

export async function generateAiAssessment(fd: FormData) {
  const id = str(fd, "id");
  const back = str(fd, "back");
  return runAction(back, async () => {
    const user = await requirePermission("signal:review");
    const m = await prisma.opportunityServiceMatch.findUniqueOrThrow({ where: { id }, include: { service: true, signal: { include: { organisation: true } } } });
    const s = m.signal;
    const r = await runStructured(
      AssessmentSchema,
      "Write an evidence-backed consulting opportunity assessment with seven parts: client business challenge; why it may require consulting support; relevant services (from the firm's service only); potential benefits/outcomes; likely stakeholder roles (titles, not names); evidence (quote only the supplied signal, with its URL) and assumptions; recommended next research or engagement step. " +
        "Use only approved credentials/case studies if supplied; if none are supplied, do not mention prior experience. Be explicit about what is assumed.",
      {
        company: s.organisation ? { name: s.organisation.name, sector: s.organisation.sector } : { name: s.companyNameRaw },
        signal: { title: s.title, description: s.description, status: s.status, evidenceStrength: s.evidenceStrength, sourceUrl: s.sourceUrl, publisher: s.sourcePublisher, publishedAt: s.publishedAt, deadline: s.deadline, statedValue: s.statedValue },
        firmService: {
          name: m.service.name, description: m.service.description, targetChallenges: m.service.targetChallenges, buyerPersonas: m.service.buyerPersonas,
          deliveryCapabilities: m.service.deliveryCapabilities, approvedCredentials: m.service.approvedCredentials, approvedCaseStudies: m.service.caseStudies,
        },
      },
      3000,
    );
    if (!r.ok) throw new Error(r.reason === "NOT_CONFIGURED" ? "AI is not configured; the rule-based assessment remains in place. An administrator can add a Claude API key in Settings → Integrations." : r.message);
    // Evidence URLs must come from the signal itself — drop any URL the model introduced.
    const evidence = r.data.evidence.map((e) => ({ ...e, sourceUrl: e.sourceUrl && e.sourceUrl === s.sourceUrl ? e.sourceUrl : null }));
    await prisma.opportunityServiceMatch.update({ where: { id }, data: { assessment: { ...r.data, evidence } as unknown as Prisma.InputJsonValue, generatedBy: "AI", decision: "PENDING" } });
    await audit(user.id, "match.ai_assessment", "OpportunityServiceMatch", id, { model: r.model });
    return "AI assessment generated — review before relying on it.";
  });
}

export async function reclassifySignal(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/radar/${id}`, async () => {
    const user = await requirePermission("signal:review");
    const s = await prisma.signal.findUniqueOrThrow({ where: { id }, include: { organisation: true } });
    const services = await prisma.serviceOffering.findMany({ where: { active: true }, select: { name: true } });
    const ai = await aiClassify(s, s.organisation?.name ?? s.companyNameRaw, services.map((x) => x.name));
    if (!ai) throw new Error("AI classification unavailable (not configured or failed). The rule-based classification remains.");
    const ceiling: Status = s.providerKey === "find-a-tender" ? "CONFIRMED_PURCHASING" : s.status === "CONFIRMED_PURCHASING" ? "CONFIRMED_PURCHASING" : s.status === "POTENTIAL_DEMAND" ? "POTENTIAL_DEMAND" : "UNVERIFIED_HYPOTHESIS";
    await prisma.signal.update({ where: { id }, data: { ...ai, status: capStatus(ai.status, ceiling) } });
    await audit(user.id, "signal.ai_classify", "Signal", id);
    return "Signal reclassified by AI (status cannot be raised above what the source supports).";
  });
}

export async function linkSignalCompany(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/radar/${id}`, async () => {
    const user = await requirePermission("signal:review");
    let orgId = optStr(fd, "organisationId");
    if (!orgId) {
      const name = str(fd, "companyName");
      const found = name ? await findExistingOrganisation({ name }) : null;
      if (!found) throw new Error("No matching company found. Save the company first via Prospect Discovery.");
      orgId = found.id;
    }
    await prisma.signal.update({ where: { id }, data: { organisationId: orgId } });
    await audit(user.id, "signal.link_company", "Signal", id, { organisationId: orgId });
    await scoreOrganisation(orgId, user.id);
    return "Signal linked to company.";
  });
}

export async function qualifySignal(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/radar/${id}`, async () => {
    const user = await requirePermission("score:review");
    const s = await prisma.signal.findUniqueOrThrow({ where: { id } });
    if (!s.organisationId) throw new Error("Link this signal to a company before qualifying it.");
    await prisma.organisation.update({ where: { id: s.organisationId }, data: { saved: true } });
    const lead = await ensureLead(s.organisationId, user.id, s.id);
    const score = await scoreLead(lead.id);
    await scoreOrganisation(s.organisationId, user.id);
    await audit(user.id, "lead.create", "Lead", lead.id, { signalId: id, total: score.total });
    return { redirectTo: `/qualification?lead=${lead.id}`, notice: `Lead created and scored: ${score.summary}` };
  });
}
