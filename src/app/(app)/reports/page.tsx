import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { demoFilter } from "@/lib/settings";
import { PURSUIT_STAGES, STAGE_LABELS, SIGNAL_CATEGORY_LABELS, SIGNAL_STATUS_LABELS } from "@/lib/constants";
import { Card, PageHeader, LinkButton } from "@/components/ui";

export const metadata = { title: "Reports & Analytics" };

function Bars({ rows, unit = "" }: { rows: Array<{ label: string; value: number; tone?: string }>; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row" className="w-48 py-1 pr-3 text-left text-xs font-medium text-slate-600">{r.label}</th>
            <td className="py-1">
              <div className="flex items-center gap-2">
                <div className="h-3 rounded-sm bg-brand-500" style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value ? 4 : 0, background: r.tone }} aria-hidden />
                <span className="text-xs tabular-nums text-slate-700">{r.value.toLocaleString("en-GB")}{unit}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function ReportsPage() {
  await requireUser();
  const demo = await demoFilter();
  const since = new Date(Date.now() - 90 * 86400000);
  const [byStage, bySignalCat, bySignalStatus, byProvider, byOwner, won, lost, valued, outreach, scores, weekly] = await Promise.all([
    prisma.pursuit.groupBy({ by: ["stage"], where: demo, _count: true }),
    prisma.signal.groupBy({ by: ["category"], where: { ...demo, review: { not: "DISMISSED" }, detectedAt: { gte: since } }, _count: true }),
    prisma.signal.groupBy({ by: ["status"], where: { ...demo, review: { not: "DISMISSED" }, detectedAt: { gte: since } }, _count: true }),
    prisma.signal.groupBy({ by: ["providerKey"], where: { ...demo, detectedAt: { gte: since } }, _count: true }),
    prisma.pursuit.groupBy({ by: ["ownerId"], where: { ...demo, stage: { notIn: ["WON", "LOST"] } }, _count: true }),
    prisma.pursuit.count({ where: { ...demo, stage: "WON" } }),
    prisma.pursuit.count({ where: { ...demo, stage: "LOST" } }),
    prisma.pursuit.aggregate({ where: { ...demo, stage: { notIn: ["WON", "LOST"] }, estimatedValue: { not: null } }, _sum: { estimatedValue: true }, _count: true }),
    prisma.outreachDraft.groupBy({ by: ["status"], where: { organisation: demo }, _count: true }),
    prisma.leadScore.findMany({ where: { lead: { organisation: demo } }, orderBy: { createdAt: "desc" }, distinct: ["leadId"], select: { total: true, confidence: true } }),
    prisma.$queryRaw<Array<{ week: Date; n: bigint }>>`SELECT date_trunc('week', "detectedAt") AS week, count(*) AS n FROM "Signal" WHERE "detectedAt" >= ${since} GROUP BY 1 ORDER BY 1`,
  ]);
  const owners = await prisma.user.findMany({ where: { id: { in: byOwner.map((o) => o.ownerId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const totalPursuits = await prisma.pursuit.count({ where: { ...demo, stage: { notIn: ["WON", "LOST"] } } });
  const bands = [
    { label: "70–100", value: scores.filter((s) => (s.total ?? -1) >= 70).length, tone: "#10b981" },
    { label: "45–69", value: scores.filter((s) => (s.total ?? -1) >= 45 && (s.total ?? -1) < 70).length, tone: "#f59e0b" },
    { label: "0–44", value: scores.filter((s) => s.total != null && s.total < 45).length, tone: "#f87171" },
    { label: "Unknown", value: scores.filter((s) => s.total == null).length, tone: "#94a3b8" },
  ];
  const avgConf = scores.length ? Math.round(scores.reduce((a, s) => a + s.confidence, 0) / scores.length) : 0;

  return (
    <>
      <PageHeader title="Reports & Analytics" description="Pipeline, signal and qualification analytics. Values shown are only those entered by users — none are estimated." actions={<><LinkButton href="/api/export/pursuits">Pursuits CSV</LinkButton><LinkButton href="/api/export/companies">Companies CSV</LinkButton><LinkButton href="/api/export/signals">Signals CSV</LinkButton></>} />
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label="Open pursuits" value={totalPursuits.toString()} />
        <Kpi label="Win rate (closed)" value={won + lost ? `${Math.round((won / (won + lost)) * 100)}%` : "—"} sub={`${won} won · ${lost} lost`} />
        <Kpi label="User-entered open value" value={valued._sum.estimatedValue ? `£${Number(valued._sum.estimatedValue).toLocaleString("en-GB")}` : "—"} sub={`${valued._count} of ${totalPursuits} pursuits have a value`} />
        <Kpi label="Average qualification confidence" value={`${avgConf}%`} sub={`${scores.length} scored leads`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Pipeline by stage"><Bars rows={PURSUIT_STAGES.map((s) => ({ label: STAGE_LABELS[s], value: byStage.find((b) => b.stage === s)?._count ?? 0 }))} /></Card>
        <Card title="Lead score distribution (latest per lead)"><Bars rows={bands} /></Card>
        <Card title="Signals by category (90 days)"><Bars rows={bySignalCat.sort((a, b) => b._count - a._count).map((b) => ({ label: SIGNAL_CATEGORY_LABELS[b.category], value: b._count }))} /></Card>
        <Card title="Signals by status (90 days)"><Bars rows={bySignalStatus.map((b) => ({ label: SIGNAL_STATUS_LABELS[b.status], value: b._count }))} /></Card>
        <Card title="Signals detected per week (90 days)"><Bars rows={weekly.map((w) => ({ label: `w/c ${new Date(w.week).toLocaleDateString("en-GB")}`, value: Number(w.n) }))} /></Card>
        <Card title="Signals by source (90 days)"><Bars rows={byProvider.map((b) => ({ label: b.providerKey, value: b._count }))} /></Card>
        <Card title="Open pursuits by owner"><Bars rows={byOwner.map((b) => ({ label: owners.find((o) => o.id === b.ownerId)?.name ?? "Unassigned", value: b._count }))} /></Card>
        <Card title="Outreach governance"><Bars rows={outreach.map((o) => ({ label: o.status.replace(/_/g, " ").toLowerCase(), value: o._count }))} /></Card>
      </div>
    </>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  );
}
