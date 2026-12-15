import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { demoFilter } from "@/lib/settings";
import { Card, DemoBadge, EmptyState, FlashMessages, LinkButton, PageHeader, ReviewBadge, ScoreBar, SignalStatusBadge } from "@/components/ui";
import { ScoreBreakdown } from "@/components/score";
import { PendingButton, DecisionButton } from "@/components/client";
import { rescoreAll, rescoreLead, reviewScore } from "../../actions/scoring";

export const metadata = { title: "Opportunity Qualification" };

export default async function QualificationPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const demo = await demoFilter();
  const leads = await prisma.lead.findMany({
    where: { organisation: demo },
    include: {
      organisation: { select: { id: true, name: true, isDemo: true, sector: true } },
      signal: { select: { id: true, title: true, status: true } },
      scores: { orderBy: { createdAt: "desc" }, take: 1, include: { components: true, reviewedBy: { select: { name: true } } } },
      pursuits: { select: { id: true } },
    },
  });
  leads.sort((a, b) => (b.scores[0]?.total ?? -1) - (a.scores[0]?.total ?? -1));
  const selected = leads.find((l) => l.id === sp.lead) ?? leads[0];
  const history = selected ? await prisma.leadScore.findMany({ where: { leadId: selected.id }, orderBy: { createdAt: "desc" }, take: 6, select: { id: true, total: true, confidence: true, createdAt: true, decision: true } }) : [];
  const s = selected?.scores[0];

  return (
    <>
      <PageHeader
        title="Opportunity Qualification"
        description="Explainable 0–100 lead scores. Unknown data is labelled unknown and never scored positively. Qualification confidence is shown separately from commercial attractiveness."
        actions={<>{can(user.role, "scoring:configure") && <form action={rescoreAll}><PendingButton pendingLabel="Rescoring…" className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50">Rescore all</PendingButton></form>}<LinkButton href="/settings/scoring">Weights &amp; ICP</LinkButton></>}
      />
      <FlashMessages searchParams={sp} />
      {leads.length === 0 ? <EmptyState title="No leads yet">Save companies or qualify signals from the Opportunity Radar.</EmptyState> : (
        <div className="grid gap-6 lg:grid-cols-5">
          <Card title={`${leads.length} lead(s)`} className="lg:col-span-2">
            <ul className="divide-y divide-slate-100">
              {leads.map((l) => (
                <li key={l.id}>
                  <Link href={`/qualification?lead=${l.id}`} className={`block rounded px-2 py-2 hover:bg-slate-50 ${selected?.id === l.id ? "bg-brand-50" : ""}`} aria-current={selected?.id === l.id ? "true" : undefined}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{l.title}</span>
                      <ScoreBar value={l.scores[0]?.total ?? null} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                      <DemoBadge show={l.organisation.isDemo} />
                      {l.scores[0] && <ReviewBadge decision={l.scores[0].decision} />}
                      <span>confidence {l.scores[0]?.confidence ?? 0}%</span>
                      {l.pursuits.length > 0 && <span>· in pipeline</span>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          {selected && (
            <div className="space-y-6 lg:col-span-3">
              <Card title={selected.title} actions={<div className="flex gap-2"><form action={rescoreLead}><input type="hidden" name="leadId" value={selected.id} /><PendingButton className="text-xs text-brand-600 hover:underline">Rescore</PendingButton></form></div>}>
                <p className="mb-3 text-sm">
                  <Link className="link" href={`/companies/${selected.organisation.id}`}>{selected.organisation.name}</Link>
                  {selected.signal ? <> · based on signal <Link className="link" href={`/radar/${selected.signal.id}`}>{selected.signal.title}</Link> <SignalStatusBadge status={selected.signal.status} /></> : " · account-level qualification (all signals)"}
                </p>
                {s ? <ScoreBreakdown score={s} /> : <p className="text-sm text-slate-500">Not scored yet.</p>}
              </Card>
              {s && (
                <Card title="Your judgement">
                  <form action={reviewScore} className="space-y-2">
                <input type="hidden" name="decision" defaultValue="" />
                    <input type="hidden" name="leadId" value={selected.id} />
                    <input type="hidden" name="scoreId" value={s.id} />
                    <label className="label" htmlFor="comment">Comment on this recommendation</label>
                    <textarea id="comment" name="comment" rows={2} className="input" defaultValue={s.comment ?? ""} />
                    <div className="flex flex-wrap gap-2">
                      <DecisionButton value="CONFIRMED" className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white">Confirm recommendation</DecisionButton>
                      <DecisionButton value="DISMISSED" className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium">Dismiss</DecisionButton>
                      <LinkButton href={`/pipeline/new?organisationId=${selected.organisation.id}${selected.signal ? `&signalId=${selected.signal.id}` : ""}&leadId=${selected.id}`} variant="primary">Create pursuit</LinkButton>
                    </div>
                    {s.reviewedBy && <p className="text-xs text-slate-500">Last reviewed by {s.reviewedBy.name}.</p>}
                  </form>
                </Card>
              )}
              {history.length > 1 && (
                <Card title="Score history">
                  <table className="table"><thead><tr><th>When</th><th>Score</th><th>Confidence</th><th>Review</th></tr></thead>
                    <tbody>{history.map((h) => <tr key={h.id}><td className="text-xs">{h.createdAt.toLocaleString("en-GB")}</td><td>{h.total ?? "—"}</td><td>{h.confidence}%</td><td><ReviewBadge decision={h.decision} /></td></tr>)}</tbody>
                  </table>
                </Card>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
