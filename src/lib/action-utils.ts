import "server-only";
import { redirect, unstable_rethrow } from "next/navigation";

export function withParam(path: string, key: string, value: string) {
  const [base, query = ""] = path.split("?");
  const sp = new URLSearchParams(query);
  sp.delete("notice");
  sp.delete("error");
  sp.set(key, value.slice(0, 300));
  return `${base}?${sp.toString()}`;
}

/** Runs a server-action body, redirecting back with a success notice or an error message. */
export async function runAction(path: string, fn: () => Promise<string | void | { redirectTo: string; notice?: string }>): Promise<never> {
  let result: string | void | { redirectTo: string; notice?: string };
  try {
    result = await fn();
  } catch (e) {
    unstable_rethrow(e);
    redirect(withParam(path, "error", e instanceof Error ? e.message : "Something went wrong."));
  }
  if (result && typeof result === "object") redirect(withParam(result.redirectTo, "notice", result.notice ?? "Saved."));
  redirect(withParam(path, "notice", result ?? "Saved."));
}

export function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}
export function optStr(fd: FormData, key: string): string | null {
  const v = str(fd, key);
  return v ? v : null;
}
export function list(fd: FormData, key: string): string[] {
  return str(fd, key)
    .split(/[\n,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
export function optInt(fd: FormData, key: string): number | null {
  const v = str(fd, key).replace(/[,\s£]/g, "");
  if (!v) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${key} must be a number.`);
  return Math.round(n);
}
export function optDate(fd: FormData, key: string): Date | null {
  const v = str(fd, key);
  if (!v) return null;
  const d = new Date(v);
  if (isNaN(d.getTime())) throw new Error(`${key} is not a valid date.`);
  return d;
}
