import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/DashboardClient";
import { getCurrentUser } from "@/lib/auth";
import { buildDashboardPayload } from "@/lib/dashboard-data";
import { ensureBackgroundScheduler, ensureFreshSync } from "@/lib/meta-sync";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  ensureBackgroundScheduler();
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  await ensureFreshSync();

  const initialData = buildDashboardPayload(user);
  return <DashboardClient initialData={initialData} />;
}
