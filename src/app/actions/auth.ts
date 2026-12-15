"use server";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/session";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";

const attempts = new Map<string, { count: number; until: number }>();

export async function login(_: unknown, fd: FormData): Promise<{ error?: string }> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const next = String(fd.get("next") ?? "/");
  const a = attempts.get(email);
  if (a && a.count >= 5 && a.until > Date.now()) return { error: "Too many failed attempts. Try again in 15 minutes." };
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = !!user?.passwordHash && user.active && (await bcrypt.compare(password, user.passwordHash));
  if (!ok || !user) {
    attempts.set(email, { count: (a?.count ?? 0) + 1, until: Date.now() + 15 * 60000 });
    await audit(user?.id, "auth.login_failed", "User", user?.id, { email });
    return { error: "Invalid email or password." };
  }
  attempts.delete(email);
  const token = await signSession({ sub: user.id, role: user.role, ver: user.sessionVersion });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(user.id, "auth.login", "User", user.id);
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logout() {
  const user = await getCurrentUser();
  (await cookies()).delete(SESSION_COOKIE);
  if (user) await audit(user.id, "auth.logout", "User", user.id);
  redirect("/login");
}
