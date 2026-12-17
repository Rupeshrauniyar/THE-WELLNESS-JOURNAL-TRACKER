import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/DashboardClient";
import { getCurrentUser } from "@/lib/auth";
import { buildDashboardPayload } from "@/lib/dashboard-data";
import { getDb } from "@/lib/db";
import { runDriveSync } from "@/lib/drive-sync";
import { ensureBackgroundScheduler, getEffectiveMetaToken, runMetaSync } from "@/lib/meta-sync";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  ensureBackgroundScheduler();
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const db = getDb();
  const dctCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM dct_folders").get() as { cnt: number }
  ).cnt;
  if (dctCount === 0) {
    await runDriveSync("cron");
  }

  // If the server already has a default META_ACCESS_TOKEN and zero synced ads yet, pull immediately.
  if (getEffectiveMetaToken()) {
    const cnt = (db.prepare("SELECT COUNT(*) AS cnt FROM ads").get() as { cnt: number }).cnt;
    if (cnt === 0) {
      await runMetaSync("cron");
    }
  }

  const initialData = buildDashboardPayload(user);
  return <DashboardClient initialData={initialData} />;
}
