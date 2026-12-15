// RSS / Atom feed adapter for approved public sources (e.g. company press-release or regulator feeds).
import { providerFetch, ProviderError } from "./http";
import type { NormalizedSignal } from "./types";
import { extractDomain } from "../normalize";

export const RSS_KEY = "rss-feed";

export type FeedItem = { title: string; link: string | null; published: Date | null; summary: string | null; guid: string | null };

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(block: string, name: string): string | null {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : null;
}

export function parseFeed(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  const isAtom = /<feed[\s>]/i.test(xml) && !/<rss[\s>]/i.test(xml);
  const re = isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  for (const m of xml.match(re) ?? []) {
    const title = tag(m, "title");
    if (!title) continue;
    let link = tag(m, "link");
    if (isAtom || !link) {
      const lm = m.match(/<link[^>]*href="([^"]+)"/i);
      if (lm) link = lm[1];
    }
    const date = tag(m, "pubDate") ?? tag(m, "published") ?? tag(m, "updated") ?? tag(m, "dc:date");
    const d = date ? new Date(date) : null;
    items.push({
      title,
      link: link || null,
      published: d && !isNaN(d.getTime()) ? d : null,
      summary: tag(m, "description") ?? tag(m, "summary") ?? tag(m, "content"),
      guid: tag(m, "guid") ?? tag(m, "id"),
    });
  }
  return items;
}

export function feedItemsToSignals(items: FeedItem[], ctx: { feedUrl: string; companyName?: string | null; isCompanyFeed: boolean }): NormalizedSignal[] {
  const publisher = extractDomain(ctx.feedUrl);
  return items.map((i) => ({
    providerKey: RSS_KEY,
    externalId: i.guid ? `${publisher}:${i.guid}` : null,
    companyName: ctx.companyName ?? null,
    title: i.title,
    description: i.summary ? i.summary.slice(0, 1500) : null,
    sourceUrl: i.link,
    sourcePublisher: publisher,
    publishedAt: i.published,
    isCompanyAnnouncement: ctx.isCompanyFeed,
    sourceReliability: ctx.isCompanyFeed ? ("reputable" as const) : ("aggregated" as const),
  }));
}

export async function fetchFeed(url: string, fetchImpl?: typeof fetch): Promise<FeedItem[]> {
  if (!/^https:\/\//i.test(url)) throw new ProviderError("Only https:// feeds are permitted.", "HTTP");
  const res = await providerFetch(url, { provider: RSS_KEY, perMinute: 30, headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" }, fetchImpl });
  const xml = await res.text();
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) throw new ProviderError("The URL did not return an RSS or Atom feed.", "PARSE");
  return parseFeed(xml);
}
