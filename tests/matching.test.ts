import { describe, expect, it } from "vitest";
import { matchSignalToServices, ruleBasedAssessment, type ServiceLike } from "@/lib/matching";

const svc = (over: Partial<ServiceLike>): ServiceLike => ({
  id: over.name ?? "s", name: "Technology Transformation", practice: "Technology", description: "", targetChallenges: ["Legacy platform modernisation"],
  industries: ["Financial Services"], buyerPersonas: ["CIO", "CTO"], deliveryCapabilities: ["Target architecture design", "Programme mobilisation"],
  approvedCredentials: [], caseStudies: [], triggerKeywords: ["core banking", "modernisation"], ...over,
});

const signal = { title: "Bank launches core banking modernisation programme", category: "DIGITAL_TRANSFORMATION", status: "POTENTIAL_DEMAND", evidenceStrength: "MODERATE", sourceUrl: "https://news.example/a", sourcePublisher: "news.example" };

describe("matchSignalToServices", () => {
  it("matches on keywords, category affinity and industry with reasons", () => {
    const [m] = matchSignalToServices(signal, { name: "Bank", sector: "Financial Services" }, [svc({})]);
    expect(m.score).toBeGreaterThanOrEqual(80);
    expect(m.matchedKeywords).toEqual(["core banking", "modernisation"]);
    expect(m.reasons.length).toBeGreaterThanOrEqual(3);
  });
  it("drops weak matches below the threshold", () => {
    const r = matchSignalToServices({ ...signal, title: "Bank sponsors marathon", category: "OTHER" }, null, [svc({ name: "Deals", triggerKeywords: ["acquisition"] })]);
    expect(r).toEqual([]);
  });
  it("does not match keywords inside other words", () => {
    const r = matchSignalToServices({ ...signal, title: "Paid workshop", category: "OTHER" }, null, [svc({ name: "Data & AI", triggerKeywords: ["AI"] })]);
    expect(r).toEqual([]);
  });
});

describe("ruleBasedAssessment", () => {
  it("produces all seven parts, cites evidence and never invents credentials", () => {
    const s = svc({});
    const [m] = matchSignalToServices(signal, { name: "Bank" }, [s]);
    const a = ruleBasedAssessment(signal, { name: "Bank" }, s, m);
    expect(Object.keys(a).sort()).toEqual(["assumptions", "clientChallenge", "evidence", "likelyStakeholders", "potentialOutcomes", "recommendedNextStep", "relevantServices", "whyConsultingSupport"].sort());
    expect(a.evidence[0].sourceUrl).toBe(signal.sourceUrl);
    expect(a.assumptions.join(" ")).toMatch(/do not cite prior experience/);
    expect(a.whyConsultingSupport).toMatch(/not confirmed/);
  });
});
