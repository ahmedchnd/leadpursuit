import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getShowDemo } from "@/lib/settings";
import { ROLE_LABELS } from "@/lib/constants";
import { logout } from "../actions/auth";
import { NavLinks } from "./nav";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [alerts, showDemo, demoCount] = await Promise.all([
    prisma.alert.count({ where: { userId: user.id, read: false } }),
    getShowDemo(),
    prisma.organisation.count({ where: { isDemo: true } }),
  ]);
  return (
    <div className="min-h-screen lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="no-print border-b border-slate-800 bg-slate-900 text-slate-200 lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between px-5 py-4">
          <Link href="/" className="text-lg font-bold tracking-tight text-white">
            Opportunity<span className="text-brand-500">IQ</span>
          </Link>
          <Link href="/alerts" className="relative rounded-md px-2 py-1 text-sm text-slate-300 hover:bg-slate-800" aria-label={`${alerts} unread alerts`}>
            🔔{alerts > 0 && <span className="ml-1 rounded-full bg-red-500 px-1.5 text-xs font-semibold text-white">{alerts}</span>}
          </Link>
        </div>
        <NavLinks role={user.role} />
        <div className="mt-auto border-t border-slate-800 px-5 py-4 text-xs lg:absolute lg:bottom-0 lg:w-64">
          <p className="font-semibold text-white">{user.name}</p>
          <p className="text-slate-400">{ROLE_LABELS[user.role]}</p>
          <form action={logout} className="mt-2">
            <button className="text-slate-300 underline-offset-2 hover:underline" type="submit">Sign out</button>
          </form>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        {showDemo && demoCount > 0 && (
          <div className="no-print border-b border-violet-200 bg-violet-50 px-6 py-2 text-xs text-violet-900">
            Demo mode is on: records marked <strong>DEMO · fictional</strong> are invented for demonstration and are not real market intelligence.{" "}
            <Link href="/settings/demo" className="underline">Manage demo data</Link>
          </div>
        )}
        <main id="main" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
