import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import type { Assessment } from "@/lib/matching";
import { SIGNAL_CATEGORY_LABELS } from "@/lib/constants";
import { Badge, Card, DemoBadge, EvidenceBadge, FlashMessages, GeneratedBadge, LinkButton, Notice, PageHeader, ReviewBadge, SignalStatusBadge, SourceLink, fmtDate } from "@/components/ui";
import { PendingButton, DecisionButton } from "@/components/client";
import { generateAiAssessment, linkSignalCompany, qualifySignal, reclassifySignal, reviewMatch, reviewSignal } from "../../../actions/radar";

export const metadata = { title: "Signal" };

const STATUS_EXPLAINER: Record<string, string> = {
  CONFIRMED_PURCHASING: "An official procurement notice states the buyer intends to purchase. Check the notice for eligibility, lots and deadlines.",
  POTENTIAL_DEMAND: "The organisation has announced a specific, relevant development. Consulting demand is plausible but has not been confirmed.",
  UNVERIFIED_HYPOTHESIS: "A prospecting hypothesis based on indirect or aggregated evidence. Validate before acting.",
};

export default async function SignalPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params;
  const sp = await searchParams;
  await requireUser();
  const s = await prisma.signal.findUnique({
    where: { id },
    include: { organisation: true, matches: { include: { service: true, reviewedBy: true }, orderBy: { matchScore: "desc" } }, leads: { include: { scores: { orderBy: { createdAt: "desc" }, take: 1 } } } },
  });
  if (!s) notFound();
  const back = `/radar/${id}`;
  return (
    <>
      <PageHeader
        title={s.title}
        description={<span className="flex flex-wrap gap-1"><SignalStatusBadge status={s.status} /><EvidenceBadge strength={s.evidenceStrength} /><Badge>{SIGNAL_CATEGORY_LABELS[s.category]}</Badge><ReviewBadge decision={s.review} /><GeneratedBadge by={s.classifiedBy} /><DemoBadge show={s.isDemo} /></span>}
        actions={
          <>
            {s.organisation && <LinkButton href={`/companies/${s.organisation.id}`}>Company profile</LinkButton>}
            {s.organisation && <form action={qualifySignal}><input type="hidden" name="id" value={id} /><PendingButton>Qualify as lead</PendingButton></form>}
            {s.organisation && <LinkButton href={`/pipeline/new?organisationId=${s.organisation.id}&signalId=${id}`}>Create pursuit</LinkButton>}
          </>
        }
      />
      <FlashMessages searchParams={sp} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Event record">
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <Item label="Company">{s.organisation ? <Link className="link" href={`/companies/${s.organisation.id}`}>{s.organisation.name}</Link> : <span className="text-amber-700">Not matched{ s.companyNameRaw ? ` (source names “${s.companyNameRaw}”)` : ""}</span>}</Item>
              <Item label="Signal category">{SIGNAL_CATEGORY_LABELS[s.category]}</Item>
              <Item label="Source"><SourceLink url={s.sourceUrl} /></Item>
              <Item label="Publisher">{s.sourcePublisher ?? "—"}</Item>
              <Item label="Publication date">{fmtDate(s.publishedAt)}</Item>
              <Item label="Actual event date">{s.eventDate ? fmtDate(s.eventDate) : "Unknown"}</Item>
              <Item label="Date detected">{s.detectedAt.toLocaleString("en-GB")}</Item>
              <Item label="Deadline">{s.deadline ? fmtDate(s.deadline) : "—"}</Item>
              {s.statedValue && <Item label="Value (as stated by source)">{s.statedValue}</Item>}
              <Item label="Provider">{s.providerKey}</Item>
            </dl>
            {s.description && <p className="mt-4 whitespace-pre-wrap text-sm text-slate-700">{s.description}</p>}
            <div className="mt-4"><Notice tone={s.status === "CONFIRMED_PURCHASING" ? "success" : s.status === "POTENTIAL_DEMAND" ? "info" : "warn"} title="What this status means">{STATUS_EXPLAINER[s.status]}</Notice></div>
          </Card>

          <Card title="Consulting capability matching">
            {s.matches.length === 0 ? <p className="text-sm text-slate-500">No service in the catalogue matched this signal.</p> : (
              <div className="space-y-4">
                {s.matches.map((m) => {
                  const a = m.assessment as unknown as Assessment | null;
                  return (
                    <div key={m.id} className="rounded-md border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">{m.service.name} <span className="text-sm font-normal text-slate-500">· match {m.matchScore}/100</span></p>
                        <div className="flex gap-1"><GeneratedBadge by={m.generatedBy} /><ReviewBadge decision={m.decision} /></div>
                      </div>
                      {m.matchedKeywords.length > 0 && <p className="mt-1 text-xs text-slate-500">Matched keywords: {m.matchedKeywords.join(", ")}</p>}
                      {a && (
                        <dl className="mt-3 space-y-2 text-sm">
                          <A n={1} t="Client business challenge">{a.clientChallenge}</A>
                          <A n={2} t="Why it may require consulting support">{a.whyConsultingSupport}</A>
                          <A n={3} t="Relevant consulting services">{a.relevantServices.join(", ")}</A>
                          <A n={4} t="Potential benefits or outcomes">{a.potentialOutcomes.length ? <ul className="list-disc pl-5">{a.potentialOutcomes.map((o, i) => <li key={i}>{o}</li>)}</ul> : "—"}</A>
                          <A n={5} t="Likely stakeholders">{a.likelyStakeholders.join(", ") || "—"}</A>
                          <A n={6} t="Evidence and assumptions">
                            <ul className="list-disc pl-5">{a.evidence.map((e, i) => <li key={i}>{e.statement} {e.sourceUrl && <SourceLink url={e.sourceUrl} label={e.publisher ?? "source"} />}</li>)}</ul>
                            <p className="mt-1 text-xs font-semibold text-slate-500">Assumptions</p>
                            <ul className="list-disc pl-5 text-slate-600">{a.assumptions.map((x, i) => <li key={i}>{x}</li>)}</ul>
                          </A>
                          <A n={7} t="Recommended next step">{a.recommendedNextStep}</A>
                        </dl>
                      )}
                      {m.comment && <p className="mt-2 text-xs text-slate-600">Comment{m.reviewedBy ? ` (${m.reviewedBy.name})` : ""}: {m.comment}</p>}
                      <form action={reviewMatch} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="decision" defaultValue="" />
                        <input type="hidden" name="id" value={m.id} />
                        <input type="hidden" name="back" value={back} />
                        <div className="min-w-[14rem] flex-1"><label className="label" htmlFor={`c-${m.id}`}>Comment</label><input id={`c-${m.id}`} name="comment" className="input" defaultValue={m.comment ?? ""} /></div>
                        <DecisionButton value="CONFIRMED" className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">Confirm</DecisionButton>
                        <DecisionButton value="DISMISSED" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Dismiss</DecisionButton>
                        <button formAction={generateAiAssessment} className="rounded-md border border-violet-300 bg-violet-50 px-3 py-2 text-sm font-medium text-violet-800 hover:bg-violet-100">Generate AI assessment</button>
                      </form>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">Assessments never cite credentials or case studies that are not in the administrator-approved service catalogue.</p>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Relevance">
            <p className="text-sm">{s.relevance ?? "—"}</p>
            <p className="mt-2 text-xs font-semibold uppercase text-slate-500">Suggested buyer personas</p>
            <p className="text-sm">{s.suggestedPersonas.join(", ") || "—"}</p>
            <p className="mt-2 text-xs font-semibold uppercase text-slate-500">Suggested next action</p>
            <p className="text-sm">{s.suggestedNextAction ?? "—"}</p>
            <form action={reclassifySignal} className="mt-3"><input type="hidden" name="id" value={id} /><PendingButton className="text-xs text-violet-700 hover:underline" pendingLabel="Classifying…">Reclassify with AI</PendingButton></form>
          </Card>

          <Card title="Review this signal">
            <form action={reviewSignal} className="space-y-2">
                <input type="hidden" name="decision" defaultValue="" />
              <input type="hidden" name="id" value={id} />
              <label className="label" htmlFor="rc">Comment</label>
              <textarea id="rc" name="comment" rows={2} className="input" defaultValue={s.reviewComment ?? ""} />
              <div className="flex flex-wrap gap-2">
                <DecisionButton value="CONFIRMED" className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white">Confirm relevant</DecisionButton>
                <DecisionButton value="DISMISSED" className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium">Dismiss</DecisionButton>
                {s.review !== "PENDING" && <DecisionButton value="PENDING" className="text-sm underline">Reset</DecisionButton>}
              </div>
            </form>
          </Card>

          {!s.organisation && (
            <Card title="Link to a company">
              <form action={linkSignalCompany} className="space-y-2">
                <input type="hidden" name="id" value={id} />
                <label className="label" htmlFor="cn">Company name</label>
                <input id="cn" name="companyName" defaultValue={s.companyNameRaw ?? ""} className="input" />
                <PendingButton>Match &amp; link</PendingButton>
              </form>
            </Card>
          )}

          {s.leads.length > 0 && (
            <Card title="Leads from this signal">
              <ul className="text-sm">{s.leads.map((l) => <li key={l.id}><Link className="link" href={`/qualification?lead=${l.id}`}>{l.title}</Link> · score {l.scores[0]?.total ?? "—"}</li>)}</ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="break-words">{children}</dd></div>;
}
function A({ n, t, children }: { n: number; t: string; children: React.ReactNode }) {
  return <div><dt className="text-xs font-semibold text-slate-700">{n}. {t}</dt><dd className="text-slate-700">{children}</dd></div>;
}
