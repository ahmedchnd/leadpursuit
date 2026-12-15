"use client";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { movePursuit } from "@/app/actions/pipeline";

export type KanbanCard = { id: string; title: string; company: string; owner: string | null; priority: string; dueDate: string | null; stage: string; score: number | null; isDemo: boolean; overdue: boolean };

export function Kanban({ stages, labels, cards }: { stages: string[]; labels: Record<string, string>; cards: KanbanCard[] }) {
  const [optimistic, setOptimistic] = useOptimistic(cards, (state, m: { id: string; stage: string }) => state.map((c) => (c.id === m.id ? { ...c, stage: m.stage } : c)));
  const [, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const move = (id: string, stage: string) =>
    start(async () => {
      setError(null);
      setOptimistic({ id, stage });
      const r = await movePursuit(id, stage);
      if (!r.ok) setError(r.error ?? "Move failed");
    });

  return (
    <div>
      {error && <p role="alert" className="mb-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex gap-3 overflow-x-auto pb-4">
        {stages.map((stage) => {
          const col = optimistic.filter((c) => c.stage === stage);
          return (
            <section
              key={stage}
              aria-label={labels[stage]}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain");
                if (id) move(id, stage);
                setDragging(null);
              }}
              className="w-64 shrink-0 rounded-lg bg-slate-100 p-2"
            >
              <h3 className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-slate-600">
                {labels[stage]} <span className="rounded-full bg-white px-2 text-slate-500">{col.length}</span>
              </h3>
              <ul className="min-h-16 space-y-2">
                {col.map((c) => (
                  <li
                    key={c.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", c.id);
                      setDragging(c.id);
                    }}
                    className={`rounded-md border border-slate-200 bg-white p-2 text-sm shadow-sm ${dragging === c.id ? "opacity-50" : ""}`}
                  >
                    <Link href={`/pipeline/${c.id}`} className="font-medium text-slate-900 hover:underline">{c.title}</Link>
                    <p className="text-xs text-slate-500">{c.company}{c.isDemo ? " · DEMO" : ""}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <span className={`rounded px-1 ${c.priority === "CRITICAL" || c.priority === "HIGH" ? "bg-red-50 text-red-700" : "bg-slate-100"}`}>{c.priority.toLowerCase()}</span>
                      {c.score != null && <span>score {c.score}</span>}
                      {c.dueDate && <span className={c.overdue ? "font-semibold text-red-600" : ""}>{c.overdue ? "overdue " : "due "}{c.dueDate}</span>}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{c.owner ?? "Unassigned"}</p>
                    <label className="sr-only" htmlFor={`mv-${c.id}`}>Move {c.title} to stage</label>
                    <select id={`mv-${c.id}`} className="mt-1 w-full rounded border border-slate-200 bg-slate-50 text-[11px]" value={c.stage} onChange={(e) => move(c.id, e.target.value)}>
                      {stages.map((s) => <option key={s} value={s}>{labels[s]}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
