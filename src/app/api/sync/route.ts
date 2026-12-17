import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { runDriveSync } from "@/lib/drive-sync";
import { getSyncStatusInfo, runMetaSync } from "@/lib/meta-sync";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const [driveResult, metaResult] = await Promise.all([
    runDriveSync("manual"),
    runMetaSync("manual"),
  ]);

  return NextResponse.json({
    ok: driveResult.ok && metaResult.ok,
    driveOk: driveResult.ok,
    foldersSynced: driveResult.foldersSynced,
    driveError: driveResult.error,
    adsSynced: metaResult.adsSynced,
    accountsSynced: metaResult.accountsSynced,
    error: metaResult.error,
    sync: getSyncStatusInfo(),
  });
}
