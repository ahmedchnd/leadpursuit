import { describe, expect, it, beforeAll } from "vitest";
import { randomBytes } from "node:crypto";
import { can, PERMISSIONS } from "@/lib/permissions";
import { decryptSecret, encryptSecret, hint } from "@/lib/crypto";
import { AssessmentSchema, jsonSchemaOf, OutreachDraftSchema, SignalClassificationSchema } from "@/lib/ai/schemas";

describe("RBAC", () => {
  it("restricts administration to admins", () => {
    for (const p of ["service:manage", "scoring:configure", "integration:manage", "user:manage", "audit:read", "privacy:manage"] as const) {
      expect(can("ADMIN", p)).toBe(true);
      expect(can("PARTNER", p)).toBe(false);
      expect(can("ANALYST", p)).toBe(false);
    }
  });
  it("viewers are read-only and analysts cannot approve outreach", () => {
    const viewerPerms = (Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]).filter((p) => can("VIEWER", p));
    expect(viewerPerms).toEqual(["company:read"]);
    expect(can("ANALYST", "outreach:draft")).toBe(true);
    expect(can("ANALYST", "outreach:approve")).toBe(false);
    expect(can("ANALYST", "document:confidential")).toBe(false);
    expect(can(null, "company:read")).toBe(false);
    expect(can("UNKNOWN", "company:read")).toBe(false);
  });
});

describe("credential encryption", () => {
  beforeAll(() => {
    process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  });
  it("round-trips and uses a random IV", () => {
    const a = encryptSecret("secret-api-key-1234");
    const b = encryptSecret("secret-api-key-1234");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1.")).toBe(true);
    expect(decryptSecret(a)).toBe("secret-api-key-1234");
    expect(hint("secret-api-key-1234")).toBe("…1234");
  });
  it("detects tampering", () => {
    const parts = encryptSecret("x").split(".");
    parts[3] = Buffer.from("y").toString("base64");
    expect(() => decryptSecret(parts.join("."))).toThrow();
  });
});

describe("AI output schemas", () => {
  it("produce strict JSON schemas for structured outputs", () => {
    const js = jsonSchemaOf(AssessmentSchema) as { type: string; additionalProperties: boolean; required: string[]; properties: Record<string, unknown> };
    expect(js.type).toBe("object");
    expect(js.additionalProperties).toBe(false);
    expect(js.required).toHaveLength(8);
    expect(JSON.stringify(js)).not.toMatch(/maxLength|maximum/);
  });
  it("reject invalid model output", () => {
    expect(SignalClassificationSchema.safeParse({ category: "MADE_UP", status: "CONFIRMED_PURCHASING", relevance: "x", relevanceScore: 50, suggestedPersonas: [], suggestedNextAction: "y" }).success).toBe(false);
    expect(SignalClassificationSchema.safeParse({ category: "OTHER", status: "UNVERIFIED_HYPOTHESIS", relevance: "x", relevanceScore: 150, suggestedPersonas: [], suggestedNextAction: "y" }).success).toBe(false);
    expect(OutreachDraftSchema.safeParse({ subject: null, body: "Hello", factsUsed: [] }).success).toBe(true);
    expect(OutreachDraftSchema.safeParse({ subject: null, body: "", factsUsed: [] }).success).toBe(false);
  });
});
