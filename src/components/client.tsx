"use client";
import { useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
          window.prompt("Copy to clipboard:", text);
        }
      }}
      aria-live="polite"
    >
      {copied ? "Copied ✓" : label}
    </button>
  );
}

export function PrintButton({ label = "Export PDF" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="no-print inline-flex items-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
      {label}
    </button>
  );
}

/** Submit button that asks for confirmation and shows a pending state. */
export function ConfirmButton({ children, message, className, formAction }: { children: ReactNode; message: string; className?: string; formAction?: (fd: FormData) => void | Promise<void> }) {
  return (
    <button
      type="submit"
      formAction={formAction}
      className={className ?? "inline-flex items-center rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700"}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}

export function PendingButton({ children, pendingLabel = "Working…", className }: { children: ReactNode; pendingLabel?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={className ?? "inline-flex items-center justify-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}


/**
 * Submit button that records which decision was chosen in the form's hidden `decision` input.
 * (The clicked button's own name/value is not reliably included when a form posts to a server action.)
 */
export function DecisionButton({ value, children, className, field = "decision" }: { value: string; children: ReactNode; className?: string; field?: string }) {
  return (
    <button
      type="submit"
      className={className}
      onClick={(e) => {
        const el = e.currentTarget.form?.elements.namedItem(field);
        if (el instanceof HTMLInputElement) el.value = value;
      }}
    >
      {children}
    </button>
  );
}
