import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const services = await prisma.serviceOffering.findMany({ orderBy: { name: "asc" } });
  const out = services.map(({ id: _id, createdAt: _c, updatedAt: _u, isExample: _e, ...s }) => s);
  return new NextResponse(JSON.stringify(out, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="service-catalogue.json"' } });
}
