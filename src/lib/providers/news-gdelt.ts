// Public news search via the GDELT DOC 2.0 API (free, no credentials).
// Docs: https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/
// Returns article metadata (title, URL, publisher domain, date) only — no full text is stored.
import { providerFetch, ProviderError } from "./http";
import type { NormalizedSignal } from "./types";
import { extractDomain } from "../normalize";

export const GDELT_KEY = "news-gdelt";
const BASE = "https://api.gdeltproject.org/api/v2/doc/doc";

export type GdeltArticle = { url: string; title: string; seendate?: string; domain?: string; language?: string; sourcecountry?: string };

export function parseGdeltDate(s?: string): Date | null {
  if (!s) return null;
  const m = s.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

export function articlesToSignals(
  articles: GdeltArticle[],
  ctx: { companyName?: string | null; companyDomain?: string | null; approvedPublishers: string[] },
): NormalizedSignal[] {
  const approved = ctx.approvedPublishers.map((d) => d.toLowerCase());
  const companyDomain = extractDomain(ctx.companyDomain);
  return articles
    .filter((a) => a.url && a.title)
    .map((a) => {
      const domain = (a.domain ?? extractDomain(a.url) ?? "").toLowerCase();
      const isCompany = !!companyDomain && (domain === companyDomain || domain.endsWith("." + companyDomain));
      const reputable = approved.some((d) => domain === d || domain.endsWith("." + d));
      return {
        providerKey: GDELT_KEY,
        companyName: ctx.companyName ?? null,
        title: a.title.trim(),
        description: null,
        sourceUrl: a.url,
        sourcePublisher: domain || null,
        publishedAt: parseGdeltDate(a.seendate),
        isCompanyAnnouncement: isCompany,
        sourceReliability: isCompany || reputable ? ("reputable" as const) : ("aggregated" as const),
        raw: { domain, language: a.language, sourcecountry: a.sourcecountry },
      };
    });
}

export async function searchGdelt(query: string, opts: { timespan?: string; max?: number; fetchImpl?: typeof fetch } = {}): Promise<GdeltArticle[]> {
  const q = `${query} sourcelang:english`;
  const url = `${BASE}?query=${encodeURIComponent(q)}&mode=artlist&format=json&sort=datedesc&maxrecords=${opts.max ?? 50}&timespan=${opts.timespan ?? "1month"}`;
  const res = await providerFetch(url, { provider: GDELT_KEY, perMinute: 10, fetchImpl: opts.fetchImpl });
  const text = await res.text();
  if (!text.trim()) return [];
  try {
    const data = JSON.parse(text) as { articles?: GdeltArticle[] };
    return data.articles ?? [];
  } catch {
    // GDELT returns plain-text errors (e.g. query too short) with HTTP 200.
    throw new ProviderError(`News search rejected the query: ${text.slice(0, 160)}`, "PARSE");
  }
}
