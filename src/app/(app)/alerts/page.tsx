import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Badge, Card, EmptyState, FlashMessages, PageHeader } from "@/components/ui";
import { PendingButton } from "@/components/client";
import { checkDueDates, markAllRead } from "../../actions/alerts";

export const metadata = { title: "Alerts" };

export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const alerts = await prisma.alert.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <>
      <PageHeader title="Alerts & reminders" description="Due-date reminders, assignments, comments and approval requests." actions={<><form action={checkDueDates}><PendingButton className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Check due dates now</PendingButton></form><form action={markAllRead}><PendingButton>Mark all read</PendingButton></form></>} />
      <FlashMessages searchParams={sp} />
      <Card>
        {alerts.length === 0 ? <EmptyState title="No alerts" /> : (
          <ul className="divide-y divide-slate-100">
            {alerts.map((a) => (
              <li key={a.id} className={`flex items-start justify-between gap-3 py-3 ${a.read ? "opacity-60" : ""}`}>
                <div>
                  <p className="text-sm font-medium">{a.link ? <Link className="link" href={a.link}>{a.title}</Link> : a.title}</p>
                  <p className="text-xs text-slate-600">{a.message}</p>
                </div>
                <div className="text-right text-xs text-slate-500"><Badge tone={a.type === "OVERDUE" ? "red" : a.type === "DUE_DATE" ? "amber" : "slate"}>{a.type.toLowerCase().replace("_", " ")}</Badge><p className="mt-1">{a.createdAt.toLocaleString("en-GB")}</p></div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
