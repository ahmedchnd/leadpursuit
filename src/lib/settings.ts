import "server-only";
import { prisma } from "./db";
import type { IcpConfig } from "./scoring";
import { DEFAULT_WEIGHTS } from "./scoring";
import type { Prisma } from "@prisma/client";

export const DEFAULT_ICP: IcpConfig = {
  sectors: ["Financial Services", "Energy", "Utilities", "Public Sector", "Retail", "Telecommunications"],
  minEmployees: 250,
  maxEmployees: null,
  countries: ["United Kingdom"],
};

export const DEFAULT_RETENTION = {
  signalsDays: 730,
  stakeholdersInactiveDays: 365,
  outreachDraftsDays: 365,
  auditLogDays: 2555,
  ingestionRunsDays: 180,
};

export const DEFAULT_APPROVED_PUBLISHERS = [
  "bbc.co.uk", "ft.com", "reuters.com", "theguardian.com", "thetimes.co.uk", "cityam.com",
  "computerweekly.com", "fintechfutures.com", "gov.uk", "fca.org.uk", "bankofengland.co.uk", "londonstockexchange.com",
];

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await prisma.appSetting.findUnique({ where: { key } });
  return s ? (s.value as T) : fallback;
}

export async function setSetting(key: string, value: Prisma.InputJsonValue) {
  await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export const getIcp = () => getSetting<IcpConfig>("icp", DEFAULT_ICP);
export const getRetention = () => getSetting("retention", DEFAULT_RETENTION);
export const getApprovedPublishers = () => getSetting<string[]>("approvedPublishers", DEFAULT_APPROVED_PUBLISHERS);
export const getShowDemo = () => getSetting<boolean>("showDemo", true);
export const getAllowInternalAi = () => getSetting<boolean>("allowInternalDataToAi", false);

export async function getWeights() {
  const rows = await prisma.scoringWeight.findMany();
  if (!rows.length) return DEFAULT_WEIGHTS;
  const order = DEFAULT_WEIGHTS.map((w) => w.key as string);
  return rows.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)).map((r) => ({ key: r.key, label: r.label, weight: r.weight }));
}

/** Prisma filter that hides fictional demo records when demo mode is off. */
export async function demoFilter(): Promise<{ isDemo?: boolean }> {
  return (await getShowDemo()) ? {} : { isDemo: false };
}
