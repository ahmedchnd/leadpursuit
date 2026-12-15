// Find a Tender Service (FTS) official OCDS API adapter. No credentials required.
// Docs: https://www.find-tender.service.gov.uk/Developer/Documentation
// Endpoint: GET /api/1.0/ocdsReleasePackages?updatedFrom=…&updatedTo=…&stages=tender&limit=100
import { providerFetch, ProviderError } from "./http";
import type { NormalizedSignal } from "./types";

export const FTS_KEY = "find-a-tender";
const BASE = "https://www.find-tender.service.gov.uk";
const PER_MINUTE = 30;

/** CPV prefixes associated with consulting, advisory and technology services. */
export const CONSULTING_CPV_PREFIXES = ["794", "7922", "7221", "7222", "7224", "7226", "7259", "7231", "7232", "7260", "7300", "7341", "7221"];

type OcdsParty = { id?: string; name?: string; roles?: string[]; address?: { locality?: string; region?: string; postalCode?: string; countryName?: string } };
type OcdsClassification = { scheme?: string; id?: string; description?: string };
export type OcdsRelease = {
  id: string;
  ocid?: string;
  date?: string;
  tag?: string[];
  buyer?: { id?: string; name?: string };
  parties?: OcdsParty[];
  tender?: {
    id?: string;
    title?: string;
    description?: string;
    status?: string;
    value?: { amount?: number; currency?: string };
    classification?: OcdsClassification;
    items?: Array<{ additionalClassifications?: OcdsClassification[] }>;
    tenderPeriod?: { endDate?: string };
    mainProcurementCategory?: string;
    documents?: Array<{ url?: string }>;
  };
};

export type FtsQuery = { keywords: string[]; cpvPrefixes: string[]; lookbackDays: number };

export function parseFtsQuery(raw: string): FtsQuery {
  try {
    const j = JSON.parse(raw) as Partial<FtsQuery>;
    return {
      keywords: Array.isArray(j.keywords) ? j.keywords.map(String) : [],
      cpvPrefixes: Array.isArray(j.cpvPrefixes) && j.cpvPrefixes.length ? j.cpvPrefixes.map(String) : CONSULTING_CPV_PREFIXES,
      lookbackDays: Math.max(1, Math.min(60, Number(j.lookbackDays) || 7)),
    };
  } catch {
    return { keywords: raw.split(",").map((s) => s.trim()).filter(Boolean), cpvPrefixes: CONSULTING_CPV_PREFIXES, lookbackDays: 7 };
  }
}

export function noticeUrl(release: OcdsRelease): string {
  const m = release.id.match(/^\d{6}-\d{4}/);
  return m ? `${BASE}/Notice/${m[0]}` : `${BASE}/Search/Results?keywords=${encodeURIComponent(release.tender?.title ?? release.id)}`;
}

function cpvCodes(r: OcdsRelease): string[] {
  const codes: string[] = [];
  if (r.tender?.classification?.id) codes.push(r.tender.classification.id);
  for (const it of r.tender?.items ?? []) for (const c of it.additionalClassifications ?? []) if (c.id) codes.push(c.id);
  return codes;
}

function formatValue(v?: { amount?: number; currency?: string }): string | null {
  if (!v?.amount) return null;
  const cur = v.currency ?? "GBP";
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(v.amount) + " (as stated in notice)";
  } catch {
    return `${v.amount} ${cur} (as stated in notice)`;
  }
}

/** Converts OCDS releases into procurement signals, keeping only open or planned tenders that match the filter. */
export function releasesToSignals(releases: OcdsRelease[], q: FtsQuery): NormalizedSignal[] {
  const out: NormalizedSignal[] = [];
  for (const r of releases) {
    const t = r.tender;
    if (!t?.title) continue;
    const isTenderStage = (r.tag ?? []).some((x) => x === "tender" || x === "planning" || x === "tenderUpdate");
    if (!isTenderStage) continue;
    if (t.status && !["active", "planned", "planning"].includes(t.status)) continue;
    const codes = cpvCodes(r);
    const cpvOk = !q.cpvPrefixes.length || codes.some((c) => q.cpvPrefixes.some((p) => c.startsWith(p)));
    const text = `${t.title} ${t.description ?? ""}`.toLowerCase();
    const kwOk = !q.keywords.length || q.keywords.some((k) => text.includes(k.toLowerCase()));
    if (!cpvOk || !kwOk) continue;
    const buyerParty = r.parties?.find((p) => p.roles?.includes("buyer")) ?? null;
    const buyerName = r.buyer?.name ?? buyerParty?.name ?? null;
    const isPlanned = t.status === "planned" || t.status === "planning" || (r.tag ?? []).includes("planning");
    out.push({
      providerKey: FTS_KEY,
      externalId: r.ocid ? `${r.ocid}:${t.id ?? r.id}` : r.id,
      companyName: buyerName,
      title: `${isPlanned ? "Planned procurement" : "Open tender"}: ${t.title}`,
      description: t.description ? t.description.slice(0, 2000) : null,
      sourceUrl: noticeUrl(r),
      sourcePublisher: "Find a Tender Service (UK Government)",
      publishedAt: r.date ? new Date(r.date) : null,
      eventDate: r.date ? new Date(r.date) : null,
      deadline: t.tenderPeriod?.endDate ? new Date(t.tenderPeriod.endDate) : null,
      statedValue: formatValue(t.value),
      categoryHint: "PUBLIC_PROCUREMENT",
      isOfficialProcurementNotice: true,
      sourceReliability: "official",
      buyerSector: "Public Sector",
      raw: { id: r.id, ocid: r.ocid, cpv: codes, status: t.status, buyer: buyerParty },
    });
  }
  return out;
}

export async function fetchFtsReleases(q: FtsQuery, opts: { now?: Date; maxPages?: number; fetchImpl?: typeof fetch } = {}): Promise<OcdsRelease[]> {
  const now = opts.now ?? new Date();
  const from = new Date(now.getTime() - q.lookbackDays * 86400000);
  const fmt = (d: Date) => d.toISOString().slice(0, 19);
  let url: string | null = `${BASE}/api/1.0/ocdsReleasePackages?updatedFrom=${fmt(from)}&updatedTo=${fmt(now)}&limit=100&stages=tender`;
  const releases: OcdsRelease[] = [];
  let pages = 0;
  while (url && pages < (opts.maxPages ?? 5)) {
    const res = await providerFetch(url, { provider: FTS_KEY, perMinute: PER_MINUTE, fetchImpl: opts.fetchImpl });
    let data: { releases?: OcdsRelease[]; links?: { next?: string } };
    try {
      data = await res.json();
    } catch {
      throw new ProviderError("Find a Tender returned an unreadable response.", "PARSE");
    }
    releases.push(...(data.releases ?? []));
    url = data.links?.next ?? null;
    pages++;
  }
  return releases;
}
