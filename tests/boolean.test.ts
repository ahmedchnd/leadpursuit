import { describe, expect, it } from "vitest";
import { generateBooleanQueries, linkedinSearchUrl, orGroup, quote, validateBoolean } from "@/lib/boolean";

const UAT = {
  industry: "Financial Services",
  location: "United Kingdom",
  functions: [],
  seniority: [],
  preferredTitles: ["CIO", "CTO"],
  alternativeTitles: ["Transformation Director"],
  keywords: [],
  excludedRoles: [],
  service: "Technology Transformation",
};

describe("Boolean helpers", () => {
  it("quotes multi-word terms and strips stray quotes/parentheses", () => {
    expect(quote("CIO")).toBe("CIO");
    expect(quote("Chief Information Officer")).toBe('"Chief Information Officer"');
    expect(quote('"Head (of) IT"')).toBe('"Head of IT"');
    expect(quote("OR")).toBe('"OR"');
  });
  it("de-duplicates OR groups case-insensitively", () => {
    expect(orGroup(["CIO", "cio", "CTO"])).toBe("(CIO OR CTO)");
    expect(orGroup(["CIO"])).toBe("CIO");
    expect(orGroup([])).toBe("");
  });
  it("detects invalid syntax", () => {
    expect(validateBoolean('(CIO OR CTO')).toContain("Unbalanced parentheses.");
    expect(validateBoolean('"Chief Officer')).toContain("Unbalanced quotation marks.");
    expect(validateBoolean("CIO and CTO")).toContain("Boolean operators must be uppercase (AND, OR, NOT).");
    expect(validateBoolean("CIO AND")).toContain("Query starts or ends with an operator.");
    expect(validateBoolean("CIO AND OR CTO")).toContain("Consecutive operators.");
    expect(validateBoolean('(CIO OR "Chief Information Officer") AND banking')).toEqual([]);
  });
  it("builds a LinkedIn people-search URL without fetching anything", () => {
    expect(linkedinSearchUrl("CIO AND bank")).toBe("https://www.linkedin.com/search/results/people/?keywords=CIO%20AND%20bank");
  });
});

describe("generateBooleanQueries (UAT: Financial Services / UK / Technology Transformation)", () => {
  const qs = generateBooleanQueries(UAT);
  it("returns the five query types, each valid, with intent and a LinkedIn link", () => {
    expect(qs.map((q) => q.key)).toEqual(["broad", "executive", "budget", "sponsor", "technical"]);
    for (const q of qs) {
      expect(q.valid, `${q.key}: ${q.issues.join(", ")}`).toBe(true);
      expect(q.intent.length).toBeGreaterThan(40);
      expect(q.linkedinUrl).toContain(encodeURIComponent(q.query));
    }
  });
  it("targets the right personas", () => {
    const by = Object.fromEntries(qs.map((q) => [q.key, q.query]));
    expect(by.executive).toContain("CIO");
    expect(by.executive).toContain("CTO");
    expect(by.budget).toContain("Transformation Director");
    expect(by.sponsor).toContain('"Transformation Director"');
    expect(by.technical).toContain('"Enterprise Architect"');
    for (const q of Object.values(by)) expect(q.toLowerCase()).toContain('"financial services"');
  });
  it("excludes recruiters/sales by default and never puts location into the keywords", () => {
    for (const q of qs) {
      expect(q.query).toMatch(/NOT \(.*recruiter/);
      expect(q.query).not.toContain("United Kingdom");
      expect(q.locationNote).toContain("Location filter");
    }
  });
});
