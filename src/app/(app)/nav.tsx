"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

const NAV = [
  { href: "/", label: "Executive Dashboard" },
  { href: "/prospects", label: "Prospect Discovery" },
  { href: "/radar", label: "Opportunity Radar" },
  { href: "/boolean", label: "LinkedIn Boolean Search" },
  { href: "/companies", label: "Company Intelligence" },
  { href: "/qualification", label: "Opportunity Qualification" },
  { href: "/pipeline", label: "Pursuit Pipeline" },
  { href: "/outreach", label: "Outreach Studio" },
  { href: "/reports", label: "Reports & Analytics" },
  { href: "/settings", label: "Settings & Integrations" },
];

export function NavLinks({ role }: { role: string }) {
  const path = usePathname();
  return (
    <nav aria-label="Primary" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible">
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium",
              active ? "bg-brand-600 text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white",
            )}
          >
            {n.label}
            {n.href === "/settings" && role !== "ADMIN" && <span className="sr-only"> (limited)</span>}
          </Link>
        );
      })}
    </nav>
  );
}
