import { describe, expect, it } from "vitest";
import fixture from "./fixtures/fts-releases.synthetic.json";
import { CONSULTING_CPV_PREFIXES, noticeUrl, parseFtsQuery, releasesToSignals, type OcdsRelease } from "@/lib/providers/find-a-tender";
import { mapChCompany, mapOfficers, normalizeCountry, officerAppointmentSignals } from "@/lib/providers/companies-house";
import { articlesToSignals, parseGdeltDate, searchGdelt } from "@/lib/providers/news-gdelt";
import { feedItemsToSignals, parseFeed } from "@/lib/providers/rss";
import { csvCell, csvToObjects, parseCsv, toCsv } from "@/lib/providers/csv";
import { ProviderError, providerFetch } from "@/lib/providers/http";
import { PROVIDERS } from "@/lib/providers/registry";

const releases = fixture.releases as OcdsRelease[];

describe("Find a Tender (synthetic OCDS fixture)", () => {
  const q = parseFtsQuery(JSON.stringify({ keywords: [], lookbackDays: 7 }));
  const signals = releasesToSignals(releases, q);

  it("keeps only open/planned consulting-relevant notices", () => {
    expect(signals.map((s) => s.title)).toEqual(["Open tender: Digital transformation advisory services", "Planned procurement: Cloud migration partner"]);
  });
  it("marks notices as official confirmed procurement with source, deadline and stated value", () => {
    const [s] = signals;
    expect(s.isOfficialProcurementNotice).toBe(true);
    expect(s.sourceReliability).toBe("official");
    expect(s.companyName).toBe("Example Borough Council (synthetic)");
    expect(s.sourceUrl).toBe("https://www.find-tender.service.gov.uk/Notice/012345-2026");
    expect(s.deadline?.toISOString()).toBe("2026-06-15T12:00:00.000Z");
    expect(s.statedValue).toMatch(/£450,000 \(as stated in notice\)/);
    expect(signals[1].statedValue ?? null).toBeNull(); // no value in the notice → none invented
  });
  it("applies keyword filters and parses legacy comma queries", () => {
    expect(releasesToSignals(releases, { ...q, keywords: ["cloud"] }).map((s) => s.externalId)).toEqual(["ocds-h6vhtk-0aaaa2:T2"]);
    expect(parseFtsQuery("cloud, data")).toEqual({ keywords: ["cloud", "data"], cpvPrefixes: CONSULTING_CPV_PREFIXES, lookbackDays: 7 });
    expect(parseFtsQuery('{"lookbackDays": 999}').lookbackDays).toBe(60);
  });
  it("falls back to a search URL for unknown notice ids", () => {
    expect(noticeUrl({ id: "abc", tender: { title: "X" } })).toContain("/Search/Results?keywords=X");
  });
});

describe("Companies House mapping", () => {
  it("maps search items to normalised companies", () => {
    const c = mapChCompany({ company_number: "01234567", title: "EXAMPLE BANK PLC", company_status: "active", sic_codes: ["64191"], address: { locality: "Leeds", postal_code: "LS1 1AA", country: "England" } });
    expect(c).toMatchObject({ name: "EXAMPLE BANK PLC", companyNumber: "01234567", status: "active", country: "United Kingdom", locality: "Leeds", sector: "Financial Services" });
    expect(c.sourceUrl).toBe("https://find-and-update.company-information.service.gov.uk/company/01234567");
    expect(normalizeCountry("Scotland")).toBe("United Kingdom");
    expect(normalizeCountry("Ireland")).toBe("Ireland");
  });
  it("minimises officer data and skips resigned officers", () => {
    const o = mapOfficers("01234567", [
      { name: "SMITH, Jane", officer_role: "director", occupation: "Chief Technology Officer", appointed_on: "2026-04-01" },
      { name: "OLD, Person", officer_role: "director", appointed_on: "2010-01-01", resigned_on: "2020-01-01" },
    ]);
    expect(o).toHaveLength(1);
    expect(Object.keys(o[0]).sort()).toEqual(["appointedOn", "name", "occupation", "resignedOn", "role", "sourceUrl"]);
  });
  it("creates appointment signals only for recent appointments", () => {
    const o = mapOfficers("01234567", [
      { name: "SMITH, Jane", officer_role: "director", occupation: "Chief Technology Officer", appointed_on: "2026-04-01" },
      { name: "LONG, Serving", officer_role: "director", appointed_on: "2015-01-01" },
    ]);
    const s = officerAppointmentSignals("Example Bank PLC", "01234567", o, new Date("2026-06-01"));
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ categoryHint: "LEADERSHIP_APPOINTMENT", sourceReliability: "official", sourcePublisher: "Companies House" });
  });
});

describe("GDELT news", () => {
  it("parses GDELT timestamps", () => {
    expect(parseGdeltDate("20260520T101500Z")?.toISOString()).toBe("2026-05-20T10:15:00.000Z");
    expect(parseGdeltDate("garbage")).toBeNull();
  });
  it("treats only approved publishers or the company's own domain as reputable", () => {
    const s = articlesToSignals(
      [
        { url: "https://www.reuters.com/x", title: "Bank to modernise", domain: "reuters.com", seendate: "20260520T101500Z" },
        { url: "https://news.examplebank.co.uk/y", title: "Our cloud programme", domain: "news.examplebank.co.uk" },
        { url: "https://random-blog.example/z", title: "Rumour", domain: "random-blog.example" },
      ],
      { companyName: "Example Bank", companyDomain: "examplebank.co.uk", approvedPublishers: ["reuters.com"] },
    );
    expect(s.map((x) => [x.sourceReliability, x.isCompanyAnnouncement])).toEqual([["reputable", false], ["reputable", true], ["aggregated", false]]);
  });
  it("surfaces plain-text API errors as ProviderError instead of empty results", async () => {
    const fetchImpl = (async () => new Response("Your search contained a phrase that was too short.", { status: 200 })) as typeof fetch;
    await expect(searchGdelt("ab", { fetchImpl })).rejects.toBeInstanceOf(ProviderError);
  });
});

describe("providerFetch", () => {
  it("raises AUTH errors without retrying", async () => {
    let calls = 0;
    const fetchImpl = (async () => { calls++; return new Response("no", { status: 401 }); }) as typeof fetch;
    await expect(providerFetch("https://api.example/x", { provider: "t1", perMinute: 600, fetchImpl })).rejects.toMatchObject({ kind: "AUTH", status: 401 });
    expect(calls).toBe(1);
  });
  it("retries on 5xx and then succeeds", async () => {
    let calls = 0;
    const fetchImpl = (async () => (++calls < 2 ? new Response("", { status: 503, headers: { "Retry-After": "0" } }) : new Response("ok"))) as typeof fetch;
    const res = await providerFetch("https://api.example/y", { provider: "t2", perMinute: 600, fetchImpl });
    expect(await res.text()).toBe("ok");
    expect(calls).toBe(2);
  });
});

describe("RSS / Atom", () => {
  it("parses RSS and Atom feeds", () => {
    const rss = `<rss><channel><item><title><![CDATA[Bank &amp; Co appoints CIO]]></title><link>https://ex.example/a</link><pubDate>Wed, 20 May 2026 09:00:00 GMT</pubDate><guid>a1</guid><description>&lt;p&gt;Hello&lt;/p&gt;</description></item></channel></rss>`;
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Update</title><link href="https://ex.example/b"/><updated>2026-05-21T00:00:00Z</updated><id>b1</id></entry></feed>`;
    const [r] = parseFeed(rss);
    expect(r).toMatchObject({ title: "Bank & Co appoints CIO", link: "https://ex.example/a", guid: "a1" });
    expect(r.published?.toISOString()).toBe("2026-05-20T09:00:00.000Z");
    expect(parseFeed(atom)[0]).toMatchObject({ title: "Update", link: "https://ex.example/b", guid: "b1" });
  });
  it("labels company newsroom feeds as company announcements", () => {
    const items = parseFeed(`<rss><item><title>X</title><link>https://co.example/x</link></item></rss>`);
    expect(feedItemsToSignals(items, { feedUrl: "https://co.example/feed", isCompanyFeed: true })[0]).toMatchObject({ isCompanyAnnouncement: true, sourceReliability: "reputable" });
    expect(feedItemsToSignals(items, { feedUrl: "https://agg.example/feed", isCompanyFeed: false })[0].sourceReliability).toBe("aggregated");
  });
});

describe("CSV", () => {
  it("parses quoted fields, escaped quotes, CRLF and BOM", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
    expect(csvToObjects("Company Name,Company Number\nAcme,123")).toEqual([{ company_name: "Acme", company_number: "123" }]);
  });
  it("neutralises spreadsheet formula injection on export", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+44 20")).toBe("'+44 20");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell(null)).toBe("");
    expect(toCsv(["a"], [["x\ny"]])).toBe('a\r\n"x\ny"\r\n');
  });
});

describe("provider registry", () => {
  it("lists Priority 1 providers as implemented and later priorities as not yet implemented", () => {
    const p1 = PROVIDERS.filter((p) => p.priority === 1);
    expect(p1.every((p) => p.implemented)).toBe(true);
    expect(p1.map((p) => p.key)).toEqual(expect.arrayContaining(["companies-house", "find-a-tender", "news-gdelt", "rss-feed", "csv-upload", "anthropic"]));
    expect(PROVIDERS.filter((p) => p.priority > 1).every((p) => !p.implemented)).toBe(true);
  });
});
