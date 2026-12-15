import { describe, expect, it } from "vitest";
import { canonicalUrl, extractDomain, matchIdentity, nameSimilarity, normalizeCompanyName, normalizeCompanyNumber, signalDedupeKey } from "@/lib/normalize";

describe("company normalisation", () => {
  it("normalises legal suffixes and punctuation", () => {
    expect(normalizeCompanyName("Acme Holdings PLC")).toBe(normalizeCompanyName("ACME holdings p.l.c."));
    expect(normalizeCompanyName("Smith & Sons Limited")).toBe(normalizeCompanyName("Smith and Sons Ltd"));
  });
  it("pads Companies House numbers and keeps prefixes", () => {
    expect(normalizeCompanyNumber("1234567")).toBe("01234567");
    expect(normalizeCompanyNumber(" sc123456 ")).toBe("SC123456");
    expect(normalizeCompanyNumber("not a number!")).toBeNull();
  });
  it("extracts domains", () => {
    expect(extractDomain("https://www.Example.co.uk/about")).toBe("example.co.uk");
    expect(extractDomain("example.com")).toBe("example.com");
    expect(extractDomain(null)).toBeNull();
  });
  it("measures name similarity", () => {
    expect(nameSimilarity("Northern Rail Holdings", "Northern Rail Holdings Ltd")).toBeGreaterThanOrEqual(0.8);
    expect(nameSimilarity("Northern Rail", "Southern Water")).toBeLessThan(0.5);
  });
});

describe("matchIdentity", () => {
  const candidates = [
    { id: "a", name: "Acme Bank PLC", companyNumber: "01234567", domain: "acmebank.co.uk" },
    { id: "b", name: "Beta Insurance Group Limited", companyNumber: null, domain: "beta.example" },
  ];
  it("prefers the company number", () => {
    expect(matchIdentity({ name: "Totally different", companyNumber: "1234567" }, candidates)).toMatchObject({ id: "a", method: "company_number" });
  });
  it("falls back to domain then name", () => {
    expect(matchIdentity({ name: "x", domain: "https://www.acmebank.co.uk" }, candidates)).toMatchObject({ id: "a", method: "domain" });
    expect(matchIdentity({ name: "Beta Insurance Group Ltd" }, candidates)).toMatchObject({ id: "b", method: "name" });
  });
  it("does not merge two legal entities with the same name but different numbers", () => {
    expect(matchIdentity({ name: "Acme Bank plc", companyNumber: "99999999" }, candidates)).toBeNull();
  });
  it("returns null for no reasonable match", () => {
    expect(matchIdentity({ name: "Gamma Utilities" }, candidates)).toBeNull();
  });
});

describe("signal de-duplication", () => {
  it("prefers external ids", () => {
    expect(signalDedupeKey({ providerKey: "fts", externalId: "ocds-1", title: "x" })).toBe("fts:id:ocds-1");
  });
  it("treats tracking variants of a URL as the same article", () => {
    const a = signalDedupeKey({ providerKey: "news", sourceUrl: "https://www.news.example/a?utm_source=x#top", title: "A" });
    const b = signalDedupeKey({ providerKey: "rss", sourceUrl: "https://news.example/a", title: "B" });
    expect(a).toBe(b);
    expect(canonicalUrl("https://x.example/p?id=1&gclid=2")).toBe("https://x.example/p?id=1");
  });
  it("hashes title + organisation when there is no id or URL", () => {
    const a = signalDedupeKey({ providerKey: "csv", title: "New  CIO appointed", organisationKey: "org1" });
    const b = signalDedupeKey({ providerKey: "csv", title: "new cio appointed", organisationKey: "org1" });
    const c = signalDedupeKey({ providerKey: "csv", title: "new cio appointed", organisationKey: "org2" });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
