// JSON schemas for every AI output. Responses are validated with zod before anything is written.
import { z } from "zod";

export const CATEGORY_VALUES = [
  "DIGITAL_TRANSFORMATION", "AI_ADOPTION", "CLOUD_MODERNISATION", "ERP_TRANSFORMATION", "MERGERS_ACQUISITIONS",
  "SEPARATION_DIVESTMENT", "RESTRUCTURING_COST", "REGULATORY_CHANGE", "CYBER_RESILIENCE", "LEADERSHIP_APPOINTMENT",
  "ORGANISATIONAL_EXPANSION", "TECH_RECRUITMENT", "PUBLIC_PROCUREMENT", "OPERATIONAL_CHANGE", "STRATEGIC_INVESTMENT", "OTHER",
] as const;

export const SignalClassificationSchema = z.object({
  category: z.enum(CATEGORY_VALUES),
  status: z.enum(["CONFIRMED_PURCHASING", "POTENTIAL_DEMAND", "UNVERIFIED_HYPOTHESIS"]),
  relevance: z.string().min(1).max(600),
  relevanceScore: z.number().int().min(0).max(100),
  suggestedPersonas: z.array(z.string().max(80)).max(6),
  suggestedNextAction: z.string().min(1).max(400),
});
export type SignalClassification = z.infer<typeof SignalClassificationSchema>;

export const AssessmentSchema = z.object({
  clientChallenge: z.string().min(1).max(1200),
  whyConsultingSupport: z.string().min(1).max(1200),
  relevantServices: z.array(z.string().max(120)).min(1).max(5),
  potentialOutcomes: z.array(z.string().max(300)).max(6),
  likelyStakeholders: z.array(z.string().max(120)).max(6),
  evidence: z.array(z.object({ statement: z.string().max(500), sourceUrl: z.string().nullable(), publisher: z.string().nullable() })).max(10),
  assumptions: z.array(z.string().max(400)).max(10),
  recommendedNextStep: z.string().min(1).max(600),
});

export const BriefingAnalysisSchema = z.object({
  potentialChallenges: z.array(z.object({ challenge: z.string().max(400), basis: z.string().max(400) })).max(6),
  serviceAlignment: z.array(z.object({ service: z.string().max(120), rationale: z.string().max(500) })).max(5),
  stakeholderRoles: z.array(z.string().max(120)).max(8),
  engagementStrategy: z.string().max(1500),
  whyNow: z.string().max(800),
  openQuestions: z.array(z.string().max(300)).max(8),
});
export type BriefingAnalysis = z.infer<typeof BriefingAnalysisSchema>;

export const OutreachDraftSchema = z.object({
  subject: z.string().max(200).nullable(),
  body: z.string().min(1).max(6000),
  factsUsed: z.array(z.string().max(400)).max(12),
});
export type OutreachDraftOutput = z.infer<typeof OutreachDraftSchema>;

/** Converts a zod schema to the JSON schema format accepted by structured outputs. */
export function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete js["$schema"];
  return stripUnsupported(js) as Record<string, unknown>;
}

// Structured outputs do not support numeric/string length constraints; validation still happens with zod.
function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported);
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (["minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems", "exclusiveMinimum", "exclusiveMaximum"].includes(k)) {
        if (k === "minItems" && (v === 0 || v === 1)) out[k] = v;
        continue;
      }
      out[k] = stripUnsupported(v);
    }
    if (out.type === "object" && out.properties && out.additionalProperties === undefined) out.additionalProperties = false;
    return out;
  }
  return node;
}
