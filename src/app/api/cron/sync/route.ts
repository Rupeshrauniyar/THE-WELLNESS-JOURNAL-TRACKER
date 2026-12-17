import { NextResponse } from "next/server";
import { runDriveSync } from "@/lib/drive-sync";
import { getSyncStatusInfo, runMetaSync } from "@/lib/meta-sync";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET?.trim();
  if (expectedSecret) {
    const authHeader = request.headers.get("authorization");
    if (authHeader !== `Bearer ${expectedSecret}`) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  const [driveResult, metaResult] = await Promise.all([
    runDriveSync("cron"),
    runMetaSync("cron"),
  ]);

  return NextResponse.json({
    ok: driveResult.ok && metaResult.ok,
    drive: driveResult,
    meta: metaResult,
    sync: getSyncStatusInfo(),
  });
}
