import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { demoFilter } from "@/lib/settings";
import { rankedCompanies } from "@/lib/queries";
import { PROVIDERS } from "@/lib/providers/registry";
import { Badge, Card, DemoBadge, EmptyState, PageHeader, ScoreBar, SignalStatusBadge, StageBadge, fmtDate, LinkButton } from "@/components/ui";
import { SIGNAL_CATEGORY_LABELS } from "@/lib/constants";

export const metadata = { title: "Executive Dashboard" };

export default async function Dashboard() {
  const user = await requireUser();
  const demo = await demoFilter();
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const now = new Date();
  const [saved, newSignals, openTenders, activePursuits, myPursuits, recentSignals, ranked, integrations, lastRuns] = await Promise.all([
    prisma.organisation.count({ where: { saved: true, ...demo } }),
    prisma.signal.count({ where: { detectedAt: { gte: weekAgo }, ...demo } }),
    prisma.signal.count({ where: { status: "CONFIRMED_PURCHASING", deadline: { gt: now }, review: { not: "DISMISSED" }, ...demo } }),
    prisma.pursuit.count({ where: { stage: { notIn: ["WON", "LOST"] }, ...demo } }),
    prisma.pursuit.findMany({
      where: { OR: [{ ownerId: user.id }, { collaborators: { some: { userId: user.id } } }], stage: { notIn: ["WON", "LOST"] } },
      include: { organisation: { select: { name: true } } },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }],
      take: 8,
    }),
    prisma.signal.findMany({ where: { review: { not: "DISMISSED" }, ...demo }, include: { organisation: { select: { id: true, name: true } } }, orderBy: { detectedAt: "desc" }, take: 6 }),
    rankedCompanies(8),
    prisma.integrationConfig.findMany(),
    prisma.ingestionRun.findMany({ orderBy: { startedAt: "desc" }, take: 5 }),
  ]);
  const p1 = PROVIDERS.filter((p) => p.priority === 1 && p.implemented && p.key !== "csv-upload" && p.key !== "service-catalogue-upload");

  return (
    <>
      <PageHeader
        title="Executive Dashboard"
        description="Which clients should we pursue, why might they need our services, why now, who should we approach, and what should we do next?"
        actions={<LinkButton href="/prospects" variant="primary">Find prospects</LinkButton>}
      />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: "Saved companies", value: saved, href: "/companies" },
          { label: "Signals detected (7 days)", value: newSignals, href: "/radar" },
          { label: "Open procurement opportunities", value: openTenders, href: "/radar?status=CONFIRMED_PURCHASING" },
          { label: "Active pursuits", value: activePursuits, href: "/pipeline" },
        ].map((k) => (
          <Link key={k.label} href={k.href} className="card p-4 hover:border-brand-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{k.label}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-900">{k.value}</p>
          </Link>
        ))}
      </div>

      <Card title="Priority accounts — who to pursue, why, why now, who, and next step" className="mb-6">
        {ranked.length === 0 ? (
          <EmptyState title="No scored companies yet">
            Save companies from <Link className="link" href="/prospects">Prospect Discovery</Link> and run qualification to see them ranked here.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Score</th>
                  <th>Confidence</th>
                  <th>Why (strongest evidence)</th>
                  <th>Why now</th>
                  <th>Who</th>
                  <th>Next action</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map(({ org, score }) => {
                  const timing = score?.components.find((c) => c.key === "timing");
                  const top = org.signals[0];
                  const pursuit = org.pursuits[0];
                  return (
                    <tr key={org.id}>
                      <td>
                        <Link href={`/companies/${org.id}`} className="link font-medium">{org.name}</Link>
                        <div className="mt-1 flex gap-1"><DemoBadge show={org.isDemo} />{org.restricted && <Badge tone="red">Restricted</Badge>}</div>
                      </td>
                      <td><ScoreBar value={score?.total ?? null} /></td>
                      <td className="text-xs">{score ? `${score.confidence}%` : "—"}</td>
                      <td className="max-w-xs text-xs">{top ? <>{top.title} <div className="mt-1"><SignalStatusBadge status={top.status} /></div></> : <span className="text-slate-500">No signals — need unknown</span>}</td>
                      <td className="max-w-[12rem] text-xs">{timing?.known ? timing.explanation : <span className="text-slate-500">Unknown</span>}</td>
                      <td className="max-w-[10rem] text-xs">{top?.suggestedPersonas.slice(0, 3).join(", ") || "—"}</td>
                      <td className="max-w-xs text-xs">
                        {pursuit ? (
                          <Link className="link" href={`/pipeline/${pursuit.id}`}>{pursuit.nextAction ?? "Open pursuit"}{pursuit.dueDate ? ` (due ${fmtDate(pursuit.dueDate)})` : ""}</Link>
                        ) : (
                          top?.suggestedNextAction ?? "Research the account"
                        )}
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
        <Card title="My next actions" actions={<Link href="/pipeline?owner=me" className="link text-xs">View all</Link>}>
          {myPursuits.length === 0 ? (
            <p className="text-sm text-slate-500">No active pursuits assigned to you.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {myPursuits.map((p) => {
                const overdue = p.dueDate && p.dueDate < now;
                return (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-2">
                    <div>
                      <Link href={`/pipeline/${p.id}`} className="link text-sm font-medium">{p.title}</Link>
                      <p className="text-xs text-slate-500">{p.organisation.name} · {p.nextAction ?? "No next action set"}</p>
                    </div>
                    <div className="text-right">
                      <StageBadge stage={p.stage} />
                      <p className={`mt-1 text-xs ${overdue ? "font-semibold text-red-600" : "text-slate-500"}`}>{p.dueDate ? `${overdue ? "Overdue · " : "Due "}${fmtDate(p.dueDate)}` : "No due date"}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Latest signals" actions={<Link href="/radar" className="link text-xs">Opportunity Radar</Link>}>
          {recentSignals.length === 0 ? (
            <p className="text-sm text-slate-500">No signals yet. Configure monitored sources in the Opportunity Radar.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentSignals.map((s) => (
                <li key={s.id} className="py-2">
                  <Link href={`/radar/${s.id}`} className="link text-sm font-medium">{s.title}</Link>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                    <SignalStatusBadge status={s.status} />
                    <Badge>{SIGNAL_CATEGORY_LABELS[s.category]}</Badge>
                    <DemoBadge show={s.isDemo} />
                    <span>{s.organisation?.name ?? s.companyNameRaw ?? "Unmatched company"} · {s.sourcePublisher ?? s.providerKey} · {fmtDate(s.publishedAt ?? s.detectedAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Data source status" actions={<Link href="/settings/integrations" className="link text-xs">Integrations</Link>}>
          <ul className="divide-y divide-slate-100 text-sm">
            {p1.map((p) => {
              const cfg = integrations.find((i) => i.providerKey === p.key);
              const envConfigured = p.credential.envVar ? !!process.env[p.credential.envVar] : false;
              const configured = !p.credential.required || envConfigured || !!cfg?.credentialEncrypted;
              const status = !configured ? "NOT_CONFIGURED" : cfg?.enabled === false ? "DISABLED" : cfg?.lastCheckedAt ? cfg.status : "NOT_YET_CHECKED";
              const tone = status === "OK" ? "green" : ["NOT_CONFIGURED", "DISABLED", "NOT_YET_CHECKED"].includes(status) ? "slate" : "red";
              return (
                <li key={p.key} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <p className="font-medium">{p.name}</p>
                    {cfg?.lastError && status !== "OK" && <p className="text-xs text-red-600">{cfg.lastError}</p>}
                    {cfg?.lastSuccessAt && <p className="text-xs text-slate-500">Last success {fmtDate(cfg.lastSuccessAt)}</p>}
                  </div>
                  <Badge tone={tone}>{status.replace(/_/g, " ").toLowerCase()}</Badge>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title="Recent ingestion runs">
          {lastRuns.length === 0 ? (
            <p className="text-sm text-slate-500">No monitoring runs yet. Start the background worker (<code>npm run worker</code>) or use “Run now” on a monitored source.</p>
          ) : (
            <table className="table">
              <thead><tr><th>Provider</th><th>Status</th><th>New / dup.</th><th>Started</th></tr></thead>
              <tbody>
                {lastRuns.map((r) => (
                  <tr key={r.id}>
                    <td>{r.providerKey}</td>
                    <td><Badge tone={r.status === "SUCCEEDED" ? "green" : r.status === "FAILED" ? "red" : "slate"}>{r.status.toLowerCase()}</Badge>{r.error && <p className="mt-1 text-xs text-red-600">{r.error}</p>}</td>
                    <td className="tabular-nums">{r.itemsCreated} / {r.itemsDuplicate}</td>
                    <td className="text-xs">{r.startedAt.toLocaleString("en-GB")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
