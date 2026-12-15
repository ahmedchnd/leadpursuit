// Company identity matching and deduplication helpers. Pure functions.
import { createHash } from "node:crypto";

const LEGAL_SUFFIXES = [
  "public limited company",
  "limited liability partnership",
  "limited",
  "ltd",
  "plc",
  "llp",
  "lp",
  "inc",
  "incorporated",
  "corporation",
  "corp",
  "group",
  "holdings",
  "holding",
  "uk",
  "the",
  "co",
  "company",
  "cyf",
  "cyfyngedig",
  "ccc",
];

/** Normalises a company name for matching: lowercase, ASCII, no punctuation, no legal suffixes. */
export function normalizeCompanyName(name: string): string {
  let n = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b([a-z])\.(?=[a-z]\b)/g, "$1") // p.l.c. → plc, l.t.d. → ltd
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const s of LEGAL_SUFFIXES) {
      if (n.endsWith(" " + s)) {
        n = n.slice(0, -(s.length + 1)).trim();
        changed = true;
      }
      if (n.startsWith(s + " ")) {
        n = n.slice(s.length + 1).trim();
        changed = true;
      }
    }
  }
  return n;
}

/** Companies House numbers are 8 characters, zero-padded (e.g. 00445790, SC123456). */
export function normalizeCompanyNumber(raw: string): string | null {
  const v = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9]{1,8}$/.test(v)) return null;
  const m = v.match(/^([A-Z]{2})?(\d+)$/);
  if (!m) return v.length === 8 ? v : null;
  const prefix = m[1] ?? "";
  return prefix + m[2].padStart(8 - prefix.length, "0");
}

export function extractDomain(urlOrDomain: string | null | undefined): string | null {
  if (!urlOrDomain) return null;
  let v = urlOrDomain.trim().toLowerCase();
  if (!v) return null;
  if (!/^https?:\/\//.test(v)) v = "https://" + v;
  try {
    const host = new URL(v).hostname.replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/** Token-based Jaccard similarity between two normalised names (0..1). */
export function nameSimilarity(a: string, b: string): number {
  const ta = new Set(normalizeCompanyName(a).split(" ").filter(Boolean));
  const tb = new Set(normalizeCompanyName(b).split(" ").filter(Boolean));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export type IdentityCandidate = {
  id: string;
  name: string;
  companyNumber?: string | null;
  domain?: string | null;
};

export type IdentityQuery = { name: string; companyNumber?: string | null; domain?: string | null };

/**
 * Finds the best existing record for an incoming company.
 * Priority: exact Companies House number → exact domain → exact normalised name → high fuzzy similarity.
 */
export function matchIdentity(
  q: IdentityQuery,
  candidates: IdentityCandidate[],
): { id: string; method: "company_number" | "domain" | "name" | "fuzzy"; confidence: number } | null {
  const num = q.companyNumber ? normalizeCompanyNumber(q.companyNumber) : null;
  if (num) {
    const c = candidates.find((c) => c.companyNumber && normalizeCompanyNumber(c.companyNumber) === num);
    if (c) return { id: c.id, method: "company_number", confidence: 1 };
  }
  const dom = extractDomain(q.domain);
  if (dom) {
    const c = candidates.find((c) => extractDomain(c.domain) === dom);
    if (c) return { id: c.id, method: "domain", confidence: 0.95 };
  }
  const norm = normalizeCompanyName(q.name);
  if (norm) {
    const exact = candidates.find((c) => normalizeCompanyName(c.name) === norm);
    if (exact) {
      // A different company number on the same name means two distinct legal entities.
      if (num && exact.companyNumber && normalizeCompanyNumber(exact.companyNumber) !== num) return null;
      return { id: exact.id, method: "name", confidence: 0.85 };
    }
    let best: { id: string; s: number } | null = null;
    for (const c of candidates) {
      if (num && c.companyNumber) continue;
      const s = nameSimilarity(q.name, c.name);
      if (!best || s > best.s) best = { id: c.id, s };
    }
    if (best && best.s >= 0.8) return { id: best.id, method: "fuzzy", confidence: Number(best.s.toFixed(2)) };
  }
  return null;
}

/** Stable dedupe key for signals: provider + external id, or provider + url, or a content hash. */
export function signalDedupeKey(input: {
  providerKey: string;
  externalId?: string | null;
  sourceUrl?: string | null;
  title: string;
  organisationKey?: string | null;
}): string {
  if (input.externalId) return `${input.providerKey}:id:${input.externalId}`;
  if (input.sourceUrl) return `url:${canonicalUrl(input.sourceUrl)}`;
  const h = createHash("sha256")
    .update(`${input.organisationKey ?? ""}|${input.title.toLowerCase().replace(/\s+/g, " ").trim()}`)
    .digest("hex")
    .slice(0, 32);
  return `${input.providerKey}:hash:${h}`;
}

/** Removes tracking parameters and fragments so the same article from different links dedupes. */
export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const p of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|mc_|ref$|cmpid)/i.test(p)) u.searchParams.delete(p);
    }
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    let s = u.toString();
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s;
  } catch {
    return url.trim();
  }
}

export function contentHash(...parts: (string | null | undefined)[]): string {
  return createHash("sha256").update(parts.map((p) => p ?? "").join("|")).digest("hex");
}
