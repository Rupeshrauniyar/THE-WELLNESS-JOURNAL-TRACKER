import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBackgroundScheduler, getSyncStatusInfo } from "@/lib/meta-sync";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    ensureBackgroundScheduler();
    const db = getDb();
    const row = db.prepare("SELECT COUNT(*) AS cnt FROM ads").get() as { cnt: number };
    const sync = getSyncStatusInfo();

    return NextResponse.json({
      ok: true,
      service: "twj-ad-tracker",
      uptimeSeconds: Math.round(process.uptime()),
      trackedAds: row.cnt,
      sync,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Health check failed" },
      { status: 500 }
    );
  }
}
