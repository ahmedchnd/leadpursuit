import { LoginForm } from "./form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-900 to-slate-900 p-4">
      <div className="w-full max-w-sm rounded-xl bg-white p-8 shadow-xl">
        <div className="mb-6">
          <p className="text-xl font-bold tracking-tight text-brand-900">OpportunityIQ</p>
          <p className="text-sm text-slate-500">Consulting opportunity intelligence</p>
        </div>
        <LoginForm next={next ?? "/"} />
        <p className="mt-6 text-xs text-slate-500">
          Authorised users only. Activity is logged. Single sign-on can be enabled by your administrator (see docs/SECURITY.md).
        </p>
      </div>
    </main>
  );
}
