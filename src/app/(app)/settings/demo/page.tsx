import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getShowDemo } from "@/lib/settings";
import { Card, FlashMessages, Notice } from "@/components/ui";
import { ConfirmButton, PendingButton } from "@/components/client";
import { loadDemo, removeDemo, toggleDemo } from "../../../actions/settings";

export const metadata = { title: "Demo data" };

export default async function DemoPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const admin = can(user.role, "integration:manage");
  const [show, orgs, signals, pursuits] = await Promise.all([
    getShowDemo(),
    prisma.organisation.count({ where: { isDemo: true } }),
    prisma.signal.count({ where: { isDemo: true } }),
    prisma.pursuit.count({ where: { isDemo: true } }),
  ]);
  return (
    <>
      <FlashMessages searchParams={sp} />
      <Card title="Fictional demonstration dataset">
        <Notice tone="warn" title="Demo data is fictional">Every demo record is flagged, carries “(DEMO)” in its name, links to example.com and is badged throughout the UI. It never mixes silently with live data, and it can be hidden or removed at any time.</Notice>
        <p className="mt-4 text-sm">Currently loaded: <strong>{orgs}</strong> companies, <strong>{signals}</strong> signals, <strong>{pursuits}</strong> pursuits. Visibility: <strong>{show ? "shown" : "hidden"}</strong>.</p>
        {admin && (
          <div className="mt-4 flex flex-wrap gap-3">
            <form action={toggleDemo}><input type="hidden" name="show" value={show ? "false" : "true"} /><PendingButton>{show ? "Hide demo records" : "Show demo records"}</PendingButton></form>
            <form action={loadDemo}><PendingButton>Load / refresh demo dataset</PendingButton></form>
            <form action={removeDemo}><ConfirmButton message="Delete all demo records?" className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white">Remove demo data</ConfirmButton></form>
          </div>
        )}
      </Card>
    </>
  );
}
