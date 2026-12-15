import "server-only";
import type { OutreachType, Prisma } from "@prisma/client";
import { prisma } from "./db";
import { runStructured } from "./ai/client";
import { OutreachDraftSchema } from "./ai/schemas";
import { extractDomain } from "./normalize";
import { OUTREACH_TYPE_LABELS } from "./constants";

export type SuppressionCheck = { suppressed: boolean; reasons: string[] };

/** Checks suppression records (opt-outs, client restrictions, legal holds) and account restrictions. */
export async function checkSuppression(organisationId: string, stakeholderId?: string | null): Promise<SuppressionCheck> {
  const org = await prisma.organisation.findUniqueOrThrow({ where: { id: organisationId } });
  const st = stakeholderId ? await prisma.stakeholder.findUnique({ where: { id: stakeholderId } }) : null;
  const reasons: string[] = [];
  if (org.restricted || org.relationshipStatus === "RESTRICTED") reasons.push(`Account restricted${org.restrictionNote ? `: ${org.restrictionNote}` : ""}.`);
  const now = new Date();
  const ors: Prisma.SuppressionRecordWhereInput[] = [{ organisationId }];
  if (org.domain) ors.push({ domain: org.domain });
  const emailDomain = extractDomain(st?.businessEmail?.split("@")[1]);
  if (emailDomain) ors.push({ domain: emailDomain });
  if (st?.businessEmail) ors.push({ email: st.businessEmail.toLowerCase() });
  if (st?.name) ors.push({ personName: { equals: st.name, mode: "insensitive" } });
  const recs = await prisma.suppressionRecord.findMany({ where: { OR: ors, AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }] } });
  for (const r of recs) reasons.push(`Suppression (${r.reason.replace(/_/g, " ").toLowerCase()}) – ${r.email ?? r.domain ?? r.personName ?? "organisation"}.`);
  return { suppressed: reasons.length > 0, reasons };
}

export type DraftContext = {
  organisationId: string;
  type: OutreachType;
  pursuitId?: string | null;
  stakeholderId?: string | null;
  serviceId?: string | null;
  senderName: string;
  userContext?: string;
};

async function gatherInputs(ctx: DraftContext) {
  const org = await prisma.organisation.findUniqueOrThrow({
    where: { id: ctx.organisationId },
    include: { signals: { where: { review: { not: "DISMISSED" } }, orderBy: { publishedAt: "desc" }, take: 5 } },
  });
  const stakeholder = ctx.stakeholderId ? await prisma.stakeholder.findUnique({ where: { id: ctx.stakeholderId } }) : null;
  const service = ctx.serviceId ? await prisma.serviceOffering.findUnique({ where: { id: ctx.serviceId } }) : null;
  const pursuit = ctx.pursuitId ? await prisma.pursuit.findUnique({ where: { id: ctx.pursuitId } }) : null;
  return {
    company: { name: org.name, sector: org.sector },
    verifiedDevelopments: org.signals.map((s) => ({ title: s.title, status: s.status, source: s.sourcePublisher, url: s.sourceUrl, date: s.publishedAt?.toISOString().slice(0, 10) ?? null })),
    recipient: stakeholder ? { role: stakeholder.roleTitle, name: stakeholder.name, verified: stakeholder.verified } : null,
    approvedCapability: service
      ? { name: service.name, description: service.description, deliveryCapabilities: service.deliveryCapabilities, approvedCredentials: service.approvedCredentials, approvedCaseStudies: service.caseStudies }
      : null,
    pursuit: pursuit ? { title: pursuit.title, description: pursuit.description } : null,
    userContext: ctx.userContext?.slice(0, 2000) || null,
    sender: ctx.senderName,
  };
}

type Inputs = Awaited<ReturnType<typeof gatherInputs>>;

/** Deterministic templates that only interpolate verified data, approved capability text and user context. */
export function templateDraft(type: OutreachType, i: Inputs): { subject: string | null; body: string } {
  const greeting = i.recipient?.name ? `Dear ${formatName(i.recipient.name)},` : "Dear [name],";
  const dev = i.verifiedDevelopments[0];
  const hook = dev ? `I noted ${dev.source ? `${dev.source}'s report` : "the recent report"} that ${lowerFirst(dev.title)}${dev.date ? ` (${dev.date})` : ""}.` : `[Add a specific, verified reason for contacting ${i.company.name}.]`;
  const cap = i.approvedCapability ? `Our ${i.approvedCapability.name} team ${lowerFirst(i.approvedCapability.description)}` : "[Insert approved capability statement.]";
  const cred = i.approvedCapability?.approvedCredentials[0] ? ` ${i.approvedCapability.approvedCredentials[0]}` : "";
  const ctx = i.userContext ? `\n\n${i.userContext}` : "";
  const sign = `\n\nKind regards,\n${i.sender}`;
  switch (type) {
    case "LINKEDIN_CONNECTION":
      return { subject: null, body: `${i.recipient?.name ? `Hi ${formatName(i.recipient.name).split(" ")[0]}` : "Hi [name]"}, ${hook} I work with ${i.company.sector ?? "organisations"} leaders on ${i.approvedCapability?.name.toLowerCase() ?? "[topic]"} and would value connecting.`.slice(0, 300) };
    case "INITIAL_EMAIL":
      return { subject: `${i.company.name} – ${i.approvedCapability?.name ?? "[topic]"}`, body: `${greeting}\n\n${hook}\n\n${cap}${cred}${ctx}\n\nWould a short conversation in the coming weeks be useful? If this isn't relevant, just let me know and I won't follow up.${sign}` };
    case "WARM_INTRO_REQUEST":
      return { subject: `Introduction request – ${i.company.name}`, body: `Hi [colleague/contact],\n\nI understand you know ${i.recipient?.name ? formatName(i.recipient.name) : `the ${i.recipient?.role ?? "relevant executive"}`} at ${i.company.name}. ${hook}\n\nWould you be comfortable making an introduction? Happy to draft a short note you can forward.${ctx}${sign}` };
    case "MEETING_INVITATION":
      return { subject: `Meeting request – ${i.approvedCapability?.name ?? i.company.name}`, body: `${greeting}\n\n${hook}\n\nI'd welcome 30 minutes to share perspectives on ${i.approvedCapability?.name.toLowerCase() ?? "[topic]"} and hear your priorities. Would any of [proposed times] suit?${ctx}${sign}` };
    case "FOLLOW_UP_EMAIL":
      return { subject: `Following up – ${i.company.name}`, body: `${greeting}\n\nFollowing up on my earlier note. ${hook}\n\nIf useful, I can share a short perspective on how organisations approach this. If now isn't the right time, no problem — just let me know.${ctx}${sign}` };
    case "EXECUTIVE_BRIEFING":
      return {
        subject: `Executive briefing – ${i.company.name}`,
        body: `EXECUTIVE BRIEFING: ${i.company.name}\n\nVerified developments:\n${i.verifiedDevelopments.map((d) => `• ${d.title} (${d.source ?? "source"}${d.date ? `, ${d.date}` : ""})`).join("\n") || "• None recorded"}\n\nRelevant capability:\n${cap}${ctx}\n\nRecommended next step: [agree with account owner]`,
      };
    case "DISCOVERY_QUESTIONS":
      return {
        subject: `Discovery questions – ${i.company.name}`,
        body: [
          dev ? `1. How is the work related to “${dev.title}” being prioritised and governed?` : "1. What are your top priorities for the next 12 months?",
          "2. What outcomes would make this a success, and how will they be measured?",
          "3. Where do you have internal capacity, and where are gaps emerging?",
          "4. Who else is involved in shaping the approach and decisions?",
          "5. What has been tried already, and what did you learn?",
          "6. What timeline and constraints are you working within?",
        ].join("\n"),
      };
    case "VALUE_PROPOSITION":
      return {
        subject: `Value proposition – ${i.company.name}`,
        body: `For ${i.company.name}${dev ? `, which ${lowerFirst(dev.title)}` : ""}:\n\n${cap}\n\nHow we could help:\n${(i.approvedCapability?.deliveryCapabilities ?? ["[approved delivery capability]"]).map((c) => `• ${c}`).join("\n")}${ctx}`,
      };
  }
}

/** Lower-cases a leading common word ("Open tender…" → "open tender…") but never a proper noun such as a company name. */
function lowerFirst(s: string) {
  if (!s) return s;
  const t = s.replace(/\.$/, "");
  return /^(open|planned|new|the|a|an|recent)\b/i.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}
function formatName(n: string) {
  // Companies House format "SURNAME, Forename Middle" → "Forename Surname"
  const m = n.match(/^([^,]+),\s*(.+)$/);
  const full = m ? `${m[2].split(" ")[0]} ${m[1]}` : n;
  return full.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function createDraft(ctx: DraftContext, userId: string) {
  const inputs = await gatherInputs(ctx);
  const suppression = await checkSuppression(ctx.organisationId, ctx.stakeholderId);
  let subject: string | null;
  let body: string;
  let generatedBy: "AI" | "RULES" = "RULES";
  const ai = await runStructured(
    OutreachDraftSchema,
    `Draft a ${OUTREACH_TYPE_LABELS[ctx.type]} for a UK consulting professional. ` +
      "Use ONLY the verified developments, the approved capability text and the user context supplied. Never invent facts, credentials, clients, results or mutual connections. " +
      "Use placeholders in [square brackets] for anything not supplied. Keep it brief, specific and respectful; include an easy opt-out in emails. " +
      (ctx.type === "LINKEDIN_CONNECTION" ? "Maximum 300 characters; subject must be null." : "") +
      " List in factsUsed each supplied fact you relied on.",
    inputs,
    2000,
  );
  if (ai.ok) {
    subject = ai.data.subject;
    body = ai.data.body;
    generatedBy = "AI";
  } else {
    const t = templateDraft(ctx.type, inputs);
    subject = t.subject;
    body = t.body;
  }
  return prisma.outreachDraft.create({
    data: {
      organisationId: ctx.organisationId,
      pursuitId: ctx.pursuitId ?? null,
      stakeholderId: ctx.stakeholderId ?? null,
      type: ctx.type,
      subject,
      body,
      generatedBy,
      inputs: inputs as unknown as Prisma.InputJsonValue,
      suppressionChecked: true,
      suppressionResult: suppression.suppressed ? suppression.reasons.join(" ") : "Clear",
      createdById: userId,
      status: "DRAFT",
    },
  });
}
