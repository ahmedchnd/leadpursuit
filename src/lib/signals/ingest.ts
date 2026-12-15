import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type { NormalizedSignal } from "../providers/types";
import { classifyText, deriveStatus, capStatus, type Category } from "./classify";
import { signalDedupeKey, normalizeCompanyName } from "../normalize";
import { findExistingOrganisation, upsertOrganisation } from "../companies";
import { matchSignalToServices, ruleBasedAssessment } from "../matching";
import { runStructured } from "../ai/client";
import { SignalClassificationSchema } from "../ai/schemas";
import { getSetting, getApprovedPublishers } from "../settings";
import { ProviderError } from "../providers/http";
import { providerRuntime, recordProviderStatus } from "../providers/config";
import { fetchFtsReleases, parseFtsQuery, releasesToSignals, FTS_KEY } from "../providers/find-a-tender";
import { searchGdelt, articlesToSignals, GDELT_KEY } from "../providers/news-gdelt";
import { fetchFeed, feedItemsToSignals, RSS_KEY } from "../providers/rss";
import { refreshFromCompaniesHouse } from "../research";
import { CH_KEY } from "../providers/companies-house";
import { SIGNAL_CATEGORY_LABELS } from "../constants";

export type StoreResult = { created: number; duplicates: number; signalIds: string[] };

async function resolveOrganisation(s: NormalizedSignal, ctxOrgId?: string | null): Promise<string | null> {
  if (ctxOrgId) return ctxOrgId;
  if (!s.companyName) return null;
  const found = await findExistingOrganisation({ name: s.companyName, companyNumber: s.companyNumber });
  if (found) return found.id;
  // Procurement buyers are real, named public bodies: create an (unsaved) organisation record for them.
  if (s.isOfficialProcurementNotice) {
    const r = await upsertOrganisation({
      providerKey: s.providerKey,
      name: s.companyName,
      sicCodes: [],
      sector: s.buyerSector ?? null,
      country: "United Kingdom",
      sourceUrl: s.sourceUrl,
      raw: { createdFrom: "procurement notice buyer" },
    });
    return r.id;
  }
  return null;
}

export async function storeSignals(items: NormalizedSignal[], ctx: { organisationId?: string | null; isDemo?: boolean } = {}): Promise<StoreResult> {
  const services = await prisma.serviceOffering.findMany({ where: { active: true } });
  const aiOnIngest = await getSetting<boolean>("aiClassifyOnIngest", false);
  const result: StoreResult = { created: 0, duplicates: 0, signalIds: [] };

  for (const s of items) {
    const orgId = await resolveOrganisation(s, ctx.organisationId);
    const dedupeKey = signalDedupeKey({
      providerKey: s.providerKey,
      externalId: s.externalId,
      sourceUrl: s.sourceUrl,
      title: s.title,
      organisationKey: orgId ?? (s.companyName ? normalizeCompanyName(s.companyName) : null),
    });
    const exists = await prisma.signal.findUnique({ where: { dedupeKey }, select: { id: true } });
    if (exists) {
      result.duplicates++;
      continue;
    }
    const org = orgId ? await prisma.organisation.findUnique({ where: { id: orgId }, select: { name: true, sector: true } }) : null;
    const rules = classifyText(s.title, s.description ?? "");
    const category = (s.categoryHint as Category) ?? rules.category;
    const derived = deriveStatus({
      isOfficialProcurementNotice: s.isOfficialProcurementNotice,
      isCompanyAnnouncement: s.isCompanyAnnouncement,
      category,
      sourceReliability: s.sourceReliability,
    });
    const signalLike = { title: s.title, description: s.description, category, status: derived.status, evidenceStrength: derived.strength, sourceUrl: s.sourceUrl, sourcePublisher: s.sourcePublisher, publishedAt: s.publishedAt };
    const matches = matchSignalToServices(signalLike, org, services);

    let data: Prisma.SignalUncheckedCreateInput = {
      organisationId: orgId,
      companyNameRaw: s.companyName ?? null,
      title: s.title.slice(0, 500),
      description: s.description ?? null,
      category,
      status: derived.status,
      evidenceStrength: derived.strength,
      sourceUrl: s.sourceUrl,
      sourcePublisher: s.sourcePublisher,
      publishedAt: s.publishedAt ?? null,
      eventDate: s.eventDate ?? null,
      deadline: s.deadline ?? null,
      statedValue: s.statedValue ?? null,
      relevance: matches.length
        ? `Rule-based: ${SIGNAL_CATEGORY_LABELS[category]} signal; aligns with ${matches.slice(0, 2).map((m) => m.serviceName).join(", ")}.${rules.matchedTerms.length ? ` Terms: ${[...new Set(rules.matchedTerms)].slice(0, 5).join(", ")}.` : ""}`
        : `Rule-based: ${SIGNAL_CATEGORY_LABELS[category]} signal; no catalogue service matched.`,
      relevanceScore: matches[0]?.score ?? 0,
      suggestedPersonas: rules.personas,
      suggestedNextAction: s.isOfficialProcurementNotice ? "Review the notice documents and deadline; hold a bid/no-bid discussion." : rules.nextAction,
      providerKey: s.providerKey,
      externalId: s.externalId ?? null,
      dedupeKey,
      classifiedBy: "RULES",
      raw: (s.raw ?? undefined) as Prisma.InputJsonValue | undefined,
      isDemo: ctx.isDemo ?? false,
    };

    if (aiOnIngest) {
      const ai = await aiClassify(signalLike, org?.name ?? s.companyName ?? null, services.map((x) => x.name));
      if (ai) data = { ...data, ...ai, status: capStatus(ai.status, derived.status) };
    }

    const created = await prisma.signal.create({ data });
    result.created++;
    result.signalIds.push(created.id);
    for (const m of matches.slice(0, 3)) {
      const svc = services.find((x) => x.id === m.serviceId)!;
      await prisma.opportunityServiceMatch.create({
        data: {
          signalId: created.id,
          serviceId: m.serviceId,
          matchScore: m.score,
          matchedKeywords: m.matchedKeywords,
          assessment: ruleBasedAssessment({ ...signalLike, category: created.category, status: created.status }, org, svc, m) as unknown as Prisma.InputJsonValue,
          generatedBy: "RULES",
        },
      });
    }
  }
  return result;
}

export async function aiClassify(signal: { title: string; description?: string | null; sourcePublisher?: string | null; category: string; status: string }, companyName: string | null, serviceNames: string[]) {
  const r = await runStructured(
    SignalClassificationSchema,
    "Classify this public company development for a consulting business-development team. Choose the single best category. " +
      "Status must be CONFIRMED_PURCHASING only if this is an official procurement notice; POTENTIAL_DEMAND only if the company itself has announced a specific relevant programme; otherwise UNVERIFIED_HYPOTHESIS. " +
      "relevanceScore (0–100) reflects relevance to the listed consulting services. Personas are job roles, never named people.",
    { company: companyName, signal, consultingServices: serviceNames },
    1500,
  );
  if (!r.ok) return null;
  return {
    category: r.data.category,
    status: r.data.status,
    relevance: `AI analysis: ${r.data.relevance}`,
    relevanceScore: r.data.relevanceScore,
    suggestedPersonas: r.data.suggestedPersonas,
    suggestedNextAction: r.data.suggestedNextAction,
    classifiedBy: "AI" as const,
  };
}

// ───────────────────────── Monitored sources ─────────────────────────

export async function runMonitoredSource(sourceId: string, trigger: "SCHEDULE" | "MANUAL") {
  const src = await prisma.monitoredSource.findUniqueOrThrow({ where: { id: sourceId }, include: { organisation: true } });
  const run = await prisma.ingestionRun.create({ data: { providerKey: src.providerKey, monitoredSourceId: src.id, trigger } });
  const rt = await providerRuntime(src.providerKey);
  const finish = async (status: "SUCCEEDED" | "FAILED" | "SKIPPED" | "PARTIAL", fields: { itemsFetched?: number; itemsCreated?: number; itemsDuplicate?: number; error?: string | null }) => {
    const now = new Date();
    await prisma.ingestionRun.update({ where: { id: run.id }, data: { status, finishedAt: now, ...fields } });
    await prisma.monitoredSource.update({
      where: { id: src.id },
      data: { lastRunAt: now, lastStatus: status, lastError: fields.error ?? null, nextRunAt: new Date(now.getTime() + src.intervalMinutes * 60000) },
    });
    return { runId: run.id, status, ...fields };
  };
  if (!rt.enabled) return finish("SKIPPED", { error: "Provider is disabled or not configured. Enable it in Settings → Integrations." });

  try {
    let items: NormalizedSignal[] = [];
    let orgId: string | null = src.organisationId;
    if (src.providerKey === FTS_KEY) {
      const releases = await fetchFtsReleases(parseFtsQuery(src.query));
      items = releasesToSignals(releases, parseFtsQuery(src.query));
      orgId = null; // buyers are resolved per notice
      const fetched = releases.length;
      const r = await storeSignals(items);
      await recordProviderStatus(src.providerKey, true);
      return finish("SUCCEEDED", { itemsFetched: fetched, itemsCreated: r.created, itemsDuplicate: r.duplicates });
    } else if (src.providerKey === GDELT_KEY) {
      const q = src.organisation ? `"${src.organisation.name.replace(/"/g, "")}"${src.query ? " " + src.query : ""}` : src.query;
      const articles = await searchGdelt(q);
      items = articlesToSignals(articles, { companyName: src.organisation?.name, companyDomain: src.organisation?.domain, approvedPublishers: await getApprovedPublishers() });
    } else if (src.providerKey === RSS_KEY) {
      const feed = await fetchFeed(src.query);
      items = feedItemsToSignals(feed, { feedUrl: src.query, companyName: src.organisation?.name, isCompanyFeed: !!src.organisation });
    } else if (src.providerKey === CH_KEY) {
      if (!src.organisationId) throw new ProviderError("A Companies House monitor must be linked to a company.", "HTTP");
      const r = await refreshFromCompaniesHouse(src.organisationId, null);
      await recordProviderStatus(src.providerKey, true);
      return finish("SUCCEEDED", { itemsFetched: r.officers, itemsCreated: r.signalsCreated, itemsDuplicate: r.signalsDuplicate });
    } else {
      return finish("SKIPPED", { error: "This provider cannot be monitored." });
    }
    const r = await storeSignals(items, { organisationId: orgId });
    await recordProviderStatus(src.providerKey, true);
    return finish("SUCCEEDED", { itemsFetched: items.length, itemsCreated: r.created, itemsDuplicate: r.duplicates });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await recordProviderStatus(src.providerKey, false, msg, e instanceof ProviderError && e.kind === "RATE_LIMITED");
    return finish("FAILED", { error: msg });
  }
}
