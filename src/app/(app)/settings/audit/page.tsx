import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { Card, FlashMessages, fmtDate } from "@/components/ui";

export const metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  await requirePermission("audit:read");
  const page = Math.max(1, Number(sp.page) || 1);
  const where = {
    ...(sp.action ? { action: { contains: sp.action } } : {}),
    ...(sp.entity ? { entityType: sp.entity } : {}),
  };
  const [rows, total, entityTypes] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 100, skip: (page - 1) * 100, include: { user: { select: { name: true, email: true } } } }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" } }),
  ]);
  const qs = (p: number) => `?${new URLSearchParams({ ...(sp.action ? { action: sp.action } : {}), ...(sp.entity ? { entity: sp.entity } : {}), page: String(p) })}`;
  return (
    <>
      <FlashMessages searchParams={sp} />
      <Card title={`Audit log (${total} events)`}>
        <form className="mb-3 flex flex-wrap gap-2">
          <input name="action" defaultValue={sp.action} placeholder="Action contains…" className="input w-56" aria-label="Action" />
          <select name="entity" defaultValue={sp.entity ?? ""} className="input w-auto" aria-label="Entity type"><option value="">All entities</option>{entityTypes.map((e) => <option key={e.entityType}>{e.entityType}</option>)}</select>
          <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Filter</button>
        </form>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>When</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap text-xs">{r.createdAt.toLocaleString("en-GB")}</td>
                  <td className="text-xs">{r.user?.name ?? "System"}</td>
                  <td className="font-mono text-xs">{r.action}</td>
                  <td className="text-xs">{r.entityType}{r.entityId && <span className="block font-mono text-[10px] text-slate-400">{r.entityId}</span>}</td>
                  <td className="max-w-md truncate font-mono text-[11px] text-slate-600" title={r.details ? JSON.stringify(r.details) : ""}>{r.details ? JSON.stringify(r.details) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex gap-4 text-sm">
          {page > 1 && <a className="link" href={qs(page - 1)}>← Newer</a>}
          {page * 100 < total && <a className="link" href={qs(page + 1)}>Older →</a>}
        </div>
      </Card>
    </>
  );
}
