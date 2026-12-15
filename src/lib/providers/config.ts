import "server-only";
import { prisma } from "../db";
import { decryptSecret } from "../crypto";
import { getProvider } from "./registry";

export type ProviderRuntime = {
  enabled: boolean;
  credential: string | null;
  credentialSource: "env" | "database" | null;
  settings: Record<string, unknown>;
};

/** Resolves runtime configuration. Environment variables take precedence over stored credentials. */
export async function providerRuntime(key: string): Promise<ProviderRuntime> {
  const def = getProvider(key);
  const cfg = await prisma.integrationConfig.findUnique({ where: { providerKey: key } });
  let credential: string | null = null;
  let credentialSource: ProviderRuntime["credentialSource"] = null;
  const env = def?.credential.envVar ? process.env[def.credential.envVar] : undefined;
  if (env) {
    credential = env;
    credentialSource = "env";
  } else if (cfg?.credentialEncrypted) {
    try {
      credential = decryptSecret(cfg.credentialEncrypted);
      credentialSource = "database";
    } catch {
      credential = null;
    }
  }
  const enabled = def?.implemented ? (cfg ? cfg.enabled : !def.credential.required || !!env) : false;
  return { enabled, credential, credentialSource, settings: (cfg?.settings as Record<string, unknown>) ?? {} };
}

export async function recordProviderStatus(key: string, ok: boolean, error?: string, rateLimited = false) {
  const now = new Date();
  await prisma.integrationConfig.upsert({
    where: { providerKey: key },
    create: {
      providerKey: key,
      enabled: true,
      status: ok ? "OK" : rateLimited ? "RATE_LIMITED" : "ERROR",
      lastCheckedAt: now,
      lastSuccessAt: ok ? now : null,
      lastError: ok ? null : error ?? null,
    },
    update: {
      status: ok ? "OK" : rateLimited ? "RATE_LIMITED" : "ERROR",
      lastCheckedAt: now,
      ...(ok ? { lastSuccessAt: now, lastError: null } : { lastError: error ?? null }),
    },
  });
}
