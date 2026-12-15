import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/constants";
import { Badge, Card, FlashMessages, Notice, fmtDate } from "@/components/ui";
import { PendingButton } from "@/components/client";
import { createTeam, createUser, resetPassword, updateUser } from "../../../actions/settings";

export const metadata = { title: "Users & teams" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const me = await requirePermission("user:manage");
  const [users, teams] = await Promise.all([
    prisma.user.findMany({ orderBy: { name: "asc" }, include: { team: true } }),
    prisma.team.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { users: true } } } }),
  ]);
  const roleOptions = Object.entries(ROLE_LABELS);
  return (
    <>
      <FlashMessages searchParams={sp} />
      <div className="mb-4"><Notice tone="info">Role changes and deactivation revoke the user&apos;s sessions immediately. The app is SSO-ready (see docs/SECURITY.md); until SSO is configured, local passwords (min. 12 characters, bcrypt) are used.</Notice></div>
      <Card title={`Users (${users.length})`}>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>User</th><th>Role / team / status</th><th>Last login</th><th>Reset password</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td><div className="font-medium">{u.name} {isDemoUser(u.email) && <Badge tone="amber">Demo – cannot sign in</Badge>}{u.id === me.id && <Badge tone="blue">You</Badge>}</div><div className="text-xs text-slate-500">{u.email}</div></td>
                  <td>
                    <form action={updateUser} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={u.id} />
                      <select name="role" defaultValue={u.role} className="input w-auto" aria-label="Role">{roleOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                      <select name="teamId" defaultValue={u.teamId ?? ""} className="input w-auto" aria-label="Team"><option value="">No team</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                      <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="active" defaultChecked={u.active} /> Active</label>
                      <PendingButton className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50">Save</PendingButton>
                    </form>
                  </td>
                  <td className="text-xs">{u.lastLoginAt ? fmtDate(u.lastLoginAt) : "Never"}</td>
                  <td>
                    {!isDemoUser(u.email) && (
                      <form action={resetPassword} className="flex gap-2">
                        <input type="hidden" name="id" value={u.id} />
                        <input name="password" type="password" minLength={12} required placeholder="New password" className="input w-40" aria-label={`New password for ${u.name}`} autoComplete="new-password" />
                        <PendingButton className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50">Reset</PendingButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Invite a user">
          <form action={createUser} className="space-y-2">
            <div><label className="label" htmlFor="email">Work email</label><input id="email" name="email" type="email" required className="input" /></div>
            <div><label className="label" htmlFor="name">Name</label><input id="name" name="name" className="input" /></div>
            <div><label className="label" htmlFor="role">Role</label><select id="role" name="role" defaultValue="ANALYST" className="input">{roleOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label className="label" htmlFor="teamId">Team</label><select id="teamId" name="teamId" className="input"><option value="">No team</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <div><label className="label" htmlFor="password">Initial password (min. 12 chars)</label><input id="password" name="password" type="password" minLength={12} required className="input" autoComplete="new-password" /></div>
            <PendingButton>Create user</PendingButton>
          </form>
        </Card>
        <Card title="Teams">
          <ul className="mb-4 divide-y divide-slate-100 text-sm">{teams.map((t) => <li key={t.id} className="flex justify-between py-1.5"><span>{t.name}{t.practice && <span className="text-slate-500"> · {t.practice}</span>}</span><span className="text-slate-500">{t._count.users} members</span></li>)}</ul>
          <form action={createTeam} className="flex flex-wrap gap-2">
            <input name="name" placeholder="Team name" required className="input w-48" aria-label="Team name" />
            <input name="practice" placeholder="Practice (optional)" className="input w-48" aria-label="Practice" />
            <PendingButton>Add team</PendingButton>
          </form>
        </Card>
      </div>
    </>
  );
}

const isDemoUser = (email: string) => /^demo\.[a-z]+@example\.com$/.test(email);
