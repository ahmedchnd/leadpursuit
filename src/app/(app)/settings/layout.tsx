import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";

const TABS = [
  { href: "/settings/integrations", label: "Integrations & data sources" },
  { href: "/settings/services", label: "Service catalogue" },
  { href: "/settings/scoring", label: "Scoring & ICP" },
  { href: "/settings/users", label: "Users & teams" },
  { href: "/settings/privacy", label: "Data protection & suppression" },
  { href: "/settings/audit", label: "Audit log" },
  { href: "/settings/demo", label: "Demo data" },
];

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Settings & Integrations" description={can(user.role, "integration:manage") ? "Administer integrations, the service catalogue, scoring, users, data protection and audit." : "Most settings are managed by administrators. You can view configuration and manage suppression where your role allows."} />
      <nav aria-label="Settings" className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => <Link key={t.href} href={t.href} className="rounded-md bg-white px-3 py-1.5 text-sm ring-1 ring-slate-200 hover:bg-slate-50">{t.label}</Link>)}
      </nav>
      {children}
    </>
  );
}
