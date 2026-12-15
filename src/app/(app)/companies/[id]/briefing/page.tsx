import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { latestScoreFor } from "@/lib/scoring-service";
import type { BriefingAnalysis } from "@/lib/ai/schemas";
import type { Fact } from "@/lib/briefing";
import { RELATIONSHIP_LABELS } from "@/lib/constants";
import { PrintButton } from "@/components/client";
import { FlashMessages } from "@/components/ui";

export const metadata = { title: "Executive briefing" };

export default async function BriefingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const org = await prisma.organisation.findUnique({ where: { id }, include: { briefings: { orderBy: { createdAt: "desc" }, take: 1 }, owner: true } });
  if (!org) notFound();
  const b = org.briefings[0];
  const score = await latestScoreFor(id);
  if (!b) {
    return (
      <div className="card p-6">
        <p>No briefing has been generated yet. <Link className="link" href={`/companies/${id}`}>Return to the company profile</Link> and choose “Generate briefing”.</p>
      </div>
    );
  }
  const facts = b.facts as unknown as Fact[];
  const a = b.analysis as unknown as BriefingAnalysis & { aiNote?: string | null };
  return (
    <>
      <div className="no-print mb-4 flex items-center justify-between">
        <Link href={`/companies/${id}`} className="link text-sm">← Back to profile</Link>
        <PrintButton label="Export PDF (print → Save as PDF)" />
      </div>
      <FlashMessages searchParams={sp} />
      <article className="print-page mx-auto max-w-[210mm] bg-white p-8 text-[12px] leading-snug shadow-sm ring-1 ring-slate-200">
        <header className="mb-3 flex items-start justify-between border-b-2 border-brand-900 pb-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-brand-700">Executive briefing · Internal — not for client distribution</p>
            <h1 className="text-xl font-bold text-slate-900">{org.name}{org.isDemo && " — FICTIONAL DEMO"}</h1>
            <p className="text-slate-600">{[org.sector, org.subSector, org.region ?? org.country].filter(Boolean).join(" · ")} · {RELATIONSHIP_LABELS[org.relationshipStatus]}{org.restricted ? " · RESTRICTED ACCOUNT" : ""}</p>
          </div>
          <div className="text-right text-[10px] text-slate-500">
            <p>Generated {b.createdAt.toLocaleDateString("en-GB")}</p>
            <p>Prepared for {user.name}</p>
            <p>Account owner: {org.owner?.name ?? "Unassigned"}</p>
          </div>
        </header>

        <div className="grid grid-cols-5 gap-4">
          <section className="col-span-3">
            <h2 className="mb-1 text-[11px] font-bold uppercase tracking-wide text-emerald-800">Verified facts (sourced)</h2>
            <ol className="list-decimal space-y-0.5 pl-4">
              {facts.slice(0, 14).map((f, i) => (
                <li key={i}>
                  {f.statement} <span className="text-slate-500">[{f.source}{f.date ? `, ${f.date}` : ""}]</span>
                </li>
              ))}
            </ol>
            {facts.length === 0 && <p className="text-slate-500">No verified facts recorded.</p>}
          </section>
          <section className="col-span-2 rounded border border-slate-200 p-2">
            <h2 className="text-[11px] font-bold uppercase tracking-wide text-slate-700">Lead score</h2>
            {score ? (
              <>
                <p className="text-2xl font-bold">{score.total ?? "—"}<span className="text-sm font-normal">/100</span></p>
                <p className="text-slate-600">Attractiveness {score.attractiveness ?? "—"} · Confidence {score.confidence}%</p>
                <ul className="mt-1 space-y-0.5">{score.components.map((c) => <li key={c.id}>{c.label}: <strong>{c.known ? c.score : "unknown"}</strong> <span className="text-slate-500">({c.weight}%)</span></li>)}</ul>
              </>
            ) : <p className="text-slate-500">Not scored.</p>}
          </section>
        </div>

        <section className="mt-3 rounded border-l-4 border-violet-400 bg-violet-50/50 p-2">
          <h2 className="text-[11px] font-bold uppercase tracking-wide text-violet-800">
            Analysis — {b.generatedBy === "AI" ? `AI-generated${b.model ? ` (${b.model})` : ""}; validate before use` : "rule-based (AI not used)"}
          </h2>
          <div className="mt-1 grid grid-cols-2 gap-3">
            <div>
              <h3 className="font-semibold">Potential challenges</h3>
              <ul className="list-disc pl-4">{a.potentialChallenges.map((c, i) => <li key={i}>{c.challenge} <span className="text-slate-500">({c.basis})</span></li>)}</ul>
              <h3 className="mt-2 font-semibold">Service alignment</h3>
              <ul className="list-disc pl-4">{a.serviceAlignment.map((c, i) => <li key={i}><strong>{c.service}</strong> — {c.rationale}</li>)}</ul>
            </div>
            <div>
              <h3 className="font-semibold">Why now</h3>
              <p>{a.whyNow}</p>
              <h3 className="mt-2 font-semibold">Who to approach (roles)</h3>
              <p>{a.stakeholderRoles.join(", ") || "—"}</p>
              <h3 className="mt-2 font-semibold">Suggested engagement strategy</h3>
              <p>{a.engagementStrategy}</p>
            </div>
          </div>
          {a.openQuestions.length > 0 && <p className="mt-2"><strong>Open questions:</strong> {a.openQuestions.join(" · ")}</p>}
        </section>

        <section className="mt-3">
          <h2 className="text-[11px] font-bold uppercase tracking-wide text-slate-700">Sources</h2>
          <ol className="list-decimal pl-4 text-[10px] text-slate-600">
            {facts.filter((f) => f.url).slice(0, 12).map((f, i) => <li key={i} className="break-all">{f.source}: {f.url}</li>)}
          </ol>
        </section>
        <footer className="mt-3 border-t border-slate-200 pt-1 text-[9px] text-slate-500">
          OpportunityIQ · Facts are drawn from cited sources at the time of generation. Analysis is inferred and must not be presented to clients as fact. Contains personal data: handle under your firm&apos;s UK GDPR policy.
        </footer>
      </article>
    </>
  );
}
