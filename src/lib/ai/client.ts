import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { providerRuntime, recordProviderStatus } from "../providers/config";
import { jsonSchemaOf } from "./schemas";

export const DEFAULT_MODEL = "claude-opus-5-5";

export type AiResult<T> = { ok: true; data: T; model: string } | { ok: false; reason: "NOT_CONFIGURED" | "INVALID_OUTPUT" | "REFUSED" | "API_ERROR"; message: string };

const SYSTEM_PROMPT = `You are a research analyst inside OpportunityIQ, a business-development tool used by a UK consulting firm.
Rules you must follow:
- Use only the facts supplied in the input. Never invent company facts, figures, people, quotes, prior engagements, credentials or case studies.
- Distinguish verified facts from inference. If something is not in the input, say it is unknown.
- Never describe a general announcement as a confirmed purchasing requirement. Only an official procurement notice confirms purchasing intent.
- Write in UK English, in a concise, professional tone. No hype.
- Respond only with JSON that matches the provided schema.`;

export async function aiAvailable(): Promise<boolean> {
  const rt = await providerRuntime("anthropic");
  return rt.enabled && !!rt.credential;
}

/**
 * Runs a structured-output request and validates the response with zod.
 * Returns a typed failure instead of throwing so callers can fall back to rule-based analysis.
 */
const FALLBACK_MODELS = ["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"];
function supportsFallback(model: string): boolean {
  return FALLBACK_MODELS.includes(model);
}

export async function runStructured<T>(schema: z.ZodType<T>, task: string, input: unknown, maxTokens = 4000): Promise<AiResult<T>> {
  const rt = await providerRuntime("anthropic");
  if (!rt.enabled || !rt.credential) return { ok: false, reason: "NOT_CONFIGURED", message: "AI is not configured." };
  const model = process.env.ANTHROPIC_MODEL || (rt.settings.model as string) || DEFAULT_MODEL;
  const client = new Anthropic({ apiKey: rt.credential, maxRetries: 2 });
  try {
    const response = await client.beta.messages.create({
      stream: false,
      model,
      max_tokens: maxTokens,
      system: SYSTEM_PROMPT,
      // Server-side refusal fallback is only offered on some models (not Haiku), so request it only there.
      ...(supportsFallback(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: "medium", format: { type: "json_schema", schema: jsonSchemaOf(schema) } },
      messages: [{ role: "user", content: `${task}\n\nINPUT (JSON):\n${JSON.stringify(input, null, 2)}` }],
    });
    if (response.stop_reason === "refusal") return { ok: false, reason: "REFUSED", message: "The model declined this request." };
    const text = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, reason: "INVALID_OUTPUT", message: "AI output was not valid JSON." };
    }
    const v = schema.safeParse(parsed);
    if (!v.success) return { ok: false, reason: "INVALID_OUTPUT", message: `AI output failed validation: ${v.error.issues[0]?.message ?? "unknown"}` };
    await recordProviderStatus("anthropic", true);
    return { ok: true, data: v.data, model: response.model ?? model };
  } catch (e) {
    let message = "AI request failed.";
    if (e instanceof Anthropic.AuthenticationError) message = "AI authentication failed — check the API key.";
    else if (e instanceof Anthropic.RateLimitError) message = "AI rate limit reached — try again shortly.";
    else if (e instanceof Anthropic.APIError) message = `AI API error (${e.status ?? "?"}).`;
    else if (e instanceof Error) message = `AI request failed: ${e.message}`;
    await recordProviderStatus("anthropic", false, message, e instanceof Anthropic.RateLimitError);
    return { ok: false, reason: "API_ERROR", message };
  }
}
