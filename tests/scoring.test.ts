import { describe, expect, it } from "vitest";
import { computeScore, DEFAULT_WEIGHTS, validateWeights, type ScoringInput } from "@/lib/scoring";

const now = new Date("2026-06-01T00:00:00Z");
const base: ScoringInput = {
  org: { sector: "Financial Services", employeeCount: 3000, companyStatus: "active", country: "United Kingdom", relationshipStatus: "NEW_PROSPECT", restricted: false },
  signals: [],
  bestServiceMatch: null,
  serviceCatalogueSize: 7,
  relationships: [],
  verifiedStakeholders: 0,
  icp: { sectors: ["Financial Services"], minEmployees: 250, maxEmployees: null, countries: ["United Kingdom"] },
  weights: DEFAULT_WEIGHTS,
  now,
};

describe("validateWeights", () => {
  it("requires the default spec weights 25/25/20/15/15 to total 100", () => {
    expect(DEFAULT_WEIGHTS.map((w) => w.weight)).toEqual([25, 25, 20, 15, 15]);
    expect(validateWeights(DEFAULT_WEIGHTS)).toBeNull();
  });
  it("rejects totals other than 100 and invalid values", () => {
    expect(validateWeights([{ weight: 50 }, { weight: 40 }])).toMatch(/total 100/);
    expect(validateWeights([{ weight: 50.5 }, { weight: 49.5 }])).toMatch(/whole number/);
    expect(validateWeights([{ weight: -10 }, { weight: 110 }])).toMatch(/whole number/);
  });
});

describe("computeScore", () => {
  it("labels missing data as unknown and does not give it a positive score", () => {
    const r = computeScore(base);
    const by = Object.fromEntries(r.components.map((c) => [c.key, c]));
    expect(by.icp_fit.known).toBe(true);
    expect(by.icp_fit.score).toBe(100);
    for (const k of ["consulting_need", "capability", "relationship", "timing"]) {
      expect(by[k].known).toBe(false);
      expect(by[k].score).toBeNull();
      expect(by[k].explanation).toMatch(/^Unknown/);
    }
    // Only ICP (25%) is known: total counts unknowns as 0, attractiveness uses known data only.
    expect(r.total).toBe(25);
    expect(r.attractiveness).toBe(100);
    expect(r.confidence).toBe(25);
    expect(r.summary).toMatch(/Unknown: /);
  });

  it("returns null totals when nothing is known", () => {
    const r = computeScore({ ...base, org: { relationshipStatus: "NEW_PROSPECT", restricted: false }, serviceCatalogueSize: 0 });
    expect(r.total).toBeNull();
    expect(r.attractiveness).toBeNull();
    expect(r.confidence).toBe(0);
  });

  it("scores a confirmed tender highly with high confidence and explains each component", () => {
    const r = computeScore({
      ...base,
      signals: [{ status: "CONFIRMED_PURCHASING", evidenceStrength: "STRONG", review: "UNREVIEWED", detectedAt: now, publishedAt: new Date("2026-05-20"), deadline: new Date("2026-06-10"), title: "Open tender: core banking modernisation" }],
      bestServiceMatch: { score: 80, serviceName: "Technology Transformation" },
      relationships: [{ strength: "MODERATE", type: "PERSONAL" }],
    });
    expect(r.components.every((c) => c.known)).toBe(true);
    expect(r.confidence).toBe(100);
    expect(r.total).toBe(r.attractiveness);
    expect(r.total!).toBeGreaterThanOrEqual(85);
    expect(r.components.find((c) => c.key === "timing")!.explanation).toContain("deadline in 9 day");
  });

  it("keeps confidence separate from attractiveness (weak evidence lowers confidence)", () => {
    const weak = computeScore({ ...base, signals: [{ status: "UNVERIFIED_HYPOTHESIS", evidenceStrength: "WEAK", review: "UNREVIEWED", detectedAt: now, publishedAt: now, title: "Rumour" }] });
    const strong = computeScore({ ...base, signals: [{ status: "UNVERIFIED_HYPOTHESIS", evidenceStrength: "STRONG", review: "UNREVIEWED", detectedAt: now, publishedAt: now, title: "Register fact" }] });
    expect(weak.confidence).toBeLessThan(strong.confidence);
  });

  it("ignores dismissed signals and scores restricted accounts zero on relationship", () => {
    const r = computeScore({
      ...base,
      org: { ...base.org, restricted: true },
      signals: [{ status: "CONFIRMED_PURCHASING", evidenceStrength: "STRONG", review: "DISMISSED", detectedAt: now, title: "x" }],
    });
    const by = Object.fromEntries(r.components.map((c) => [c.key, c]));
    expect(by.consulting_need.known).toBe(false);
    expect(by.relationship.score).toBe(0);
  });

  it("respects custom weights", () => {
    const weights = DEFAULT_WEIGHTS.map((w) => ({ ...w, weight: w.key === "icp_fit" ? 100 : 0 }));
    expect(computeScore({ ...base, weights }).total).toBe(100);
  });
});
