import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { processJobs, scheduleDueWork } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Platform-scheduler entry point (e.g. Vercel Cron, Azure Logic Apps). Requires Authorization: Bearer $CRON_SECRET. */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || auth.length !== expected.length || !timingSafeEqual(Buffer.from(auth), Buffer.from(expected))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  const scheduled = await scheduleDueWork();
  const processed = await processJobs(10);
  return NextResponse.json({ ok: true, ...scheduled, ...processed });
}

export const GET = POST;
