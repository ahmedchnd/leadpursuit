import { describe, expect, it } from "vitest";
import { capStatus, classifyText, deriveStatus } from "@/lib/signals/classify";

describe("classifyText", () => {
  it("classifies common development types", () => {
    expect(classifyText("Bank appoints new Chief Information Officer").category).toBe("LEADERSHIP_APPOINTMENT");
    expect(classifyText("Insurer to migrate core systems to the cloud").category).toBe("CLOUD_MODERNISATION");
    expect(classifyText("Retailer agrees acquisition of rival").category).toBe("MERGERS_ACQUISITIONS");
  });
  it("falls back to OTHER with a manual-review action", () => {
    const r = classifyText("Company sponsors local football team");
    expect(r.category).toBe("OTHER");
    expect(r.nextAction).toMatch(/Review manually/);
  });
});

describe("deriveStatus", () => {
  it("only official procurement notices are confirmed purchasing requirements", () => {
    expect(deriveStatus({ isOfficialProcurementNotice: true, category: "PUBLIC_PROCUREMENT", sourceReliability: "official" })).toEqual({ status: "CONFIRMED_PURCHASING", strength: "STRONG" });
    expect(deriveStatus({ isCompanyAnnouncement: true, category: "CLOUD_MODERNISATION", sourceReliability: "reputable" }).status).toBe("POTENTIAL_DEMAND");
  });
  it("aggregated news and register events remain hypotheses", () => {
    expect(deriveStatus({ category: "CLOUD_MODERNISATION", sourceReliability: "aggregated" })).toEqual({ status: "UNVERIFIED_HYPOTHESIS", strength: "WEAK" });
    expect(deriveStatus({ category: "LEADERSHIP_APPOINTMENT", sourceReliability: "official" })).toEqual({ status: "UNVERIFIED_HYPOTHESIS", strength: "STRONG" });
    expect(deriveStatus({ isCompanyAnnouncement: true, category: "OTHER", sourceReliability: "reputable" }).status).toBe("UNVERIFIED_HYPOTHESIS");
  });
});

describe("capStatus", () => {
  it("lets AI downgrade but never upgrade", () => {
    expect(capStatus("CONFIRMED_PURCHASING", "POTENTIAL_DEMAND")).toBe("POTENTIAL_DEMAND");
    expect(capStatus("UNVERIFIED_HYPOTHESIS", "CONFIRMED_PURCHASING")).toBe("UNVERIFIED_HYPOTHESIS");
    expect(capStatus("POTENTIAL_DEMAND", "POTENTIAL_DEMAND")).toBe("POTENTIAL_DEMAND");
  });
});
