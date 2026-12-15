import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PROVIDERS } from "@/lib/providers/registry";
import { CONSULTING_CPV_PREFIXES, parseFtsQuery } from "@/lib/providers/find-a-tender";
import { Badge, Card, EmptyState, FlashMessages, Notice, PageHeader, fmtDate } from "@/components/ui";
import { ConfirmButton, PendingButton } from "@/components/client";
import { addMonitoredSource, deleteSource, runSourceNow, toggleSource } from "../../../actions/radar";

export const metadata = { title: "Monitored sources" };

export default async function SourcesPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  await requireUser();
  const [sources, runs, configs, jobs] = await Promise.all([
    prisma.monitoredSource.findMany({ include: { organisation: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.ingestionRun.findMany({ orderBy: { startedAt: "desc" }, take: 30, include: { monitoredSource: { select: { label: true } } } }),
    prisma.integrationConfig.findMany(),
    prisma.job.groupBy({ by: ["status"], _count: true }),
  ]);
  const monitorable = PROVIDERS.filter((p) => p.monitorable);
  const lastWorkerJob = await prisma.job.findFirst({ where: { status: { in: ["SUCCEEDED", "FAILED", "DEAD"] } }, orderBy: { updatedAt: "desc" } });

  return (
    <>
      <PageHeader title="Monitored sources" description="Configured sources are checked on a schedule by the background worker, with deduplication, refresh tracking, retries and error logging." />
      <FlashMessages searchParams={sp} />
      <div className="mb-4">
        <Notice tone="info" title="Scheduler">
          {lastWorkerJob ? <>Last background job completed {lastWorkerJob.updatedAt.toLocaleString("en-GB")}.</> : <>No background jobs have run yet — start the worker with <code>npm run worker</code> or call <code>POST /api/cron</code> from your platform scheduler.</>}{" "}
          Queue: {jobs.map((j) => `${j.status.toLowerCase()} ${j._count}`).join(", ") || "empty"}.
        </Notice>
      </div>

      <Card title="Sources" className="mb-6">
        {sources.length === 0 ? <EmptyState title="No monitored sources" /> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Source</th><th>Provider</th><th>Query / filter</th><th>Interval</th><th>Freshness</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {sources.map((s) => {
                  const cfg = configs.find((c) => c.providerKey === s.providerKey);
                  const fts = s.providerKey === "find-a-tender" ? parseFtsQuery(s.query) : null;
                  return (
                    <tr key={s.id}>
                      <td className="font-medium">{s.label}{s.organisation && <div className="text-xs"><Link className="link" href={`/companies/${s.organisation.id}`}>{s.organisation.name}</Link></div>}</td>
                      <td className="text-xs">{s.providerKey}{cfg?.enabled === false && <div><Badge tone="red">provider disabled</Badge></div>}</td>
                      <td className="max-w-xs break-words text-xs">{fts ? <>Keywords: {fts.keywords.join(", ") || "any"}<br />CPV: {fts.cpvPrefixes.join(", ")}<br />Look-back: {fts.lookbackDays} days</> : s.query || "—"}</td>
                      <td className="text-xs">{s.intervalMinutes >= 1440 ? `${(s.intervalMinutes / 1440).toFixed(1).replace(/\.0$/, "")} day(s)` : `${Math.round(s.intervalMinutes / 60)} hour(s)`}</td>
                      <td className="text-xs">Last run {s.lastRunAt ? s.lastRunAt.toLocaleString("en-GB") : "never"}<br />Next {s.enabled ? (s.nextRunAt ? s.nextRunAt.toLocaleString("en-GB") : "on next cycle") : "paused"}</td>
                      <td className="text-xs">{s.lastStatus ? <Badge tone={s.lastStatus === "SUCCEEDED" ? "green" : s.lastStatus === "FAILED" ? "red" : "amber"}>{s.lastStatus.toLowerCase()}</Badge> : "—"}{s.lastError && <p className="mt-1 text-red-700">{s.lastError}</p>}</td>
                      <td className="whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <form action={runSourceNow}><input type="hidden" name="id" value={s.id} /><PendingButton pendingLabel="Running…" className="text-xs font-medium text-brand-600 hover:underline">Run now</PendingButton></form>
                          <form action={toggleSource}><input type="hidden" name="id" value={s.id} /><button className="text-xs hover:underline">{s.enabled ? "Pause" : "Resume"}</button></form>
                          <form action={deleteSource}><input type="hidden" name="id" value={s.id} /><ConfirmButton message="Delete this monitored source?" className="text-xs text-red-600 hover:underline">Delete</ConfirmButton></form>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Add a monitored source">
          <form action={addMonitoredSource} className="space-y-3">
            <div><label className="label" htmlFor="providerKey">Provider</label>
              <select id="providerKey" name="providerKey" className="input">{monitorable.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>
            </div>
            <div><label className="label" htmlFor="label">Label</label><input id="label" name="label" className="input" placeholder="e.g. Financial services tech tenders" /></div>
            <div><label className="label" htmlFor="query">Query</label><input id="query" name="query" className="input" /></div>
            <ul className="list-disc pl-5 text-xs text-slate-600">
              <li><strong>Find a Tender:</strong> comma-separated keywords (optional), plus CPV prefixes below.</li>
              <li><strong>News search:</strong> GDELT syntax, e.g. <code>&quot;building society&quot; (transformation OR outsourcing) sourcecountry:UK</code></li>
              <li><strong>RSS:</strong> an approved https:// feed URL.</li>
              <li><strong>Companies House:</strong> link from a company profile instead.</li>
            </ul>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2"><label className="label" htmlFor="cpv">CPV prefixes (Find a Tender)</label><input id="cpv" name="cpv" className="input" defaultValue={CONSULTING_CPV_PREFIXES.slice(0, 6).join(", ")} /></div>
              <div><label className="label" htmlFor="lookbackDays">Look-back (days)</label><input id="lookbackDays" name="lookbackDays" type="number" min={1} max={60} defaultValue={7} className="input" /></div>
            </div>
            <div><label className="label" htmlFor="intervalMinutes">Check every (minutes)</label><input id="intervalMinutes" name="intervalMinutes" type="number" min={60} defaultValue={1440} className="input" /></div>
            <PendingButton>Add source</PendingButton>
          </form>
        </Card>

        <Card title="Ingestion log (latest 30 runs)">
          {runs.length === 0 ? <p className="text-sm text-slate-500">No runs yet.</p> : (
            <table className="table">
              <thead><tr><th>When</th><th>Source</th><th>Trigger</th><th>Result</th></tr></thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-xs">{r.startedAt.toLocaleString("en-GB")}</td>
                    <td className="text-xs">{r.monitoredSource?.label ?? r.providerKey}</td>
                    <td className="text-xs">{r.trigger.toLowerCase()}</td>
                    <td className="text-xs"><Badge tone={r.status === "SUCCEEDED" ? "green" : r.status === "FAILED" ? "red" : "amber"}>{r.status.toLowerCase()}</Badge> {r.itemsFetched} fetched · {r.itemsCreated} new · {r.itemsDuplicate} dup.{r.error && <p className="text-red-700">{r.error}</p>}{r.finishedAt && <p className="text-slate-500">{((r.finishedAt.getTime() - r.startedAt.getTime()) / 1000).toFixed(1)}s</p>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-xs text-slate-500">Data freshness for each provider is shown in Settings → Integrations. Last checked: {fmtDate(configs.map((c) => c.lastCheckedAt).filter(Boolean).sort().pop() ?? null)}.</p>
        </Card>
      </div>
    </>
  );
}
