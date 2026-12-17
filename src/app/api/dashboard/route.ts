import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildDashboardPayload } from "@/lib/dashboard-data";
import { ensureBackgroundScheduler, ensureFreshSync } from "@/lib/meta-sync";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  ensureBackgroundScheduler();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  await ensureFreshSync();

  const sp = request.nextUrl.searchParams;
  const payload = buildDashboardPayload(user, {
    preset: sp.get("preset"),
    from: sp.get("from"),
    to: sp.get("to"),
  });

  return NextResponse.json({ ok: true, data: payload });
}
