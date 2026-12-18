import { addNotification, detectRoleFromAdName, getDb, getSetting, setSetting } from "./db";
import { getConfiguredDriveFolderId, runDriveSync } from "./drive-sync";
import { shiftISTDate } from "./format";
import type { DisplayStatus, SyncStatusInfo } from "./types";

const GRAPH_VERSION = process.env.META_GRAPH_VERSION?.trim() || "v22.0";

const globalForSync = globalThis as unknown as {
  __twjSyncPromise?: Promise<SyncResult> | null;
  __twjSchedulerStarted?: boolean;
};

export interface SyncResult {
  ok: boolean;
  adsSynced: number;
  accountsSynced: number;
  error?: string;
}

interface MetaActionEntry {
  action_type?: string;
  value?: string;
}

interface MetaAdApiNode {
  id: string;
  name: string;
  status: string;
  effective_status: string;
  created_time?: string;
  campaign?: { id?: string; name?: string };
  adset?: { id?: string; name?: string };
  creative?: { object_type?: string; thumbnail_url?: string };
}

interface MetaInsightApiNode {
  ad_id: string;
  date_start: string;
  spend?: string;
  impressions?: string;
  inline_link_clicks?: string;
  actions?: MetaActionEntry[];
  action_values?: MetaActionEntry[];
  video_thruplay_watched_actions?: MetaActionEntry[];
}

function mapDisplayStatus(effectiveStatus: string, rawStatus: string): DisplayStatus {
  const eff = (effectiveStatus || rawStatus || "").toUpperCase();
  if (eff === "ACTIVE") return "Live";
  if (["PAUSED", "PENDING_REVIEW", "IN_PROCESS", "WITH_ISSUES"].includes(eff)) {
    return "Paused";
  }
  return "Off";
}

function inferCreativeType(
  objectType?: string,
  adName?: string
): "Video" | "Static" | "Carousel" | "Dynamic" {
  const upperType = (objectType || "").toUpperCase();
  const upperName = (adName || "").toUpperCase();
  if (upperType.includes("CAROUSEL")) return "Carousel";
  if (upperName.includes("STATIC") || upperName.includes("IMG")) return "Static";
  if (upperType.includes("VIDEO") || upperName.includes("VID") || upperName.includes("REEL")) {
    return "Video";
  }
  if (upperName.includes("DCT")) return "Dynamic";
  if (upperType === "PHOTO" || upperType === "SHARE") return "Static";
  return "Video";
}

function pickActionMetric(
  actions: MetaActionEntry[] | undefined,
  preferredTypes: string[]
): number {
  if (!actions || actions.length === 0) return 0;
  for (const type of preferredTypes) {
    const match = actions.find((a) => a.action_type === type);
    if (match && match.value !== undefined) {
      const parsed = Number(match.value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
}

async function fetchAllGraphPages<T>(initialUrl: string, token: string): Promise<T[]> {
  const results: T[] = [];
  let nextUrl: string | null = initialUrl;
  let guard = 0;

  while (nextUrl && guard < 40) {
    guard++;
    const separator = nextUrl.includes("?") ? "&" : "?";
    const fullUrl = nextUrl.includes("access_token=")
      ? nextUrl
      : `${nextUrl}${separator}access_token=${encodeURIComponent(token)}`;

    const res = await fetch(fullUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });

    const json = (await res.json()) as {
      data?: T[];
      paging?: { next?: string };
      error?: { message?: string; code?: number };
    };

    if (!res.ok || json.error) {
      const msg = json.error?.message || `Meta Graph API HTTP ${res.status}`;
      throw new Error(msg);
    }

    if (Array.isArray(json.data)) {
      results.push(...json.data);
    }
    nextUrl = json.paging?.next ?? null;
  }

  return results;
}

export function getConfiguredAdAccounts(): string[] {
  const rawJson = getSetting("meta_ad_accounts", "[]");
  try {
    const parsed = JSON.parse(rawJson);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
        .map((item) => String(item).trim())
        .filter(Boolean)
        .map((id) => (id.toLowerCase() === "auto" || id.startsWith("act_") ? id : `act_${id}`));
    }
  } catch {
    // Fallback below
  }
  const envList = (
    process.env.META_AD_ACCOUNTS?.trim() || "act_1465805651569000,act_1048790464207342"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((id) => (id.toLowerCase() === "auto" || id.startsWith("act_") ? id : `act_${id}`));
  return envList;
}

export function getTokenInfo(): { token: string; source: "env" | "database" | "none" } {
  const dbToken = getSetting("meta_access_token", "").trim();
  const envToken = process.env.META_ACCESS_TOKEN?.trim() || "";
  if (dbToken) return { token: dbToken, source: "database" };
  if (envToken) return { token: envToken, source: "env" };
  return { token: "", source: "none" };
}

export interface MetaTokenInspection {
  isValid: boolean;
  type: "SYSTEM_USER" | "USER" | "APP" | "UNKNOWN";
  neverExpires: boolean;
  expiresAt: number | null;
  blocked?: boolean;
  errorSubcode?: number | null;
  error?: string;
}

export async function inspectMetaToken(token: string): Promise<MetaTokenInspection> {
  const clean = token.trim();
  if (!clean) {
    return { isValid: false, type: "UNKNOWN", neverExpires: false, expiresAt: null, error: "Empty token" };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/debug_token?input_token=${encodeURIComponent(
        clean
      )}&access_token=${encodeURIComponent(clean)}`,
      { cache: "no-store", signal: AbortSignal.timeout(8000) }
    );
    const json = (await res.json()) as {
      data?: {
        is_valid?: boolean;
        type?: string;
        expires_at?: number;
        data_access_expires_at?: number;
        error?: { message?: string; error_subcode?: number };
      };
      error?: { message?: string; error_subcode?: number };
    };
    const data = json.data;
    if (!res.ok || json.error || !data) {
      const errMsg = json.error?.message || `HTTP ${res.status}`;
      const subcode = typeof json.error?.error_subcode === "number" ? json.error.error_subcode : null;
      const blocked = subcode === 5258005 || /api access blocked/i.test(errMsg);
      return {
        isValid: false,
        type: "UNKNOWN",
        neverExpires: false,
        expiresAt: null,
        blocked,
        errorSubcode: subcode,
        error: blocked
          ? "API access blocked by Meta Security Checkpoint (Error 5258005). System User token has NOT expired — clear the account confirmation checkpoint at facebook.com / developers.facebook.com."
          : errMsg,
      };
    }
    const expiresAt = typeof data.expires_at === "number" ? data.expires_at : null;
    const dataExpiresAt =
      typeof data.data_access_expires_at === "number" ? data.data_access_expires_at : 0;
    const rawType = (data.type || "UNKNOWN").toUpperCase();
    const type: MetaTokenInspection["type"] =
      rawType === "SYSTEM_USER" || rawType === "USER" || rawType === "APP"
        ? (rawType as MetaTokenInspection["type"])
        : "UNKNOWN";

    return {
      isValid: Boolean(data.is_valid),
      type,
      neverExpires: Boolean(data.is_valid) && expiresAt === 0 && dataExpiresAt === 0,
      expiresAt,
      error: data.error?.message,
    };
  } catch (err) {
    return {
      isValid: false,
      type: "UNKNOWN",
      neverExpires: false,
      expiresAt: null,
      error: err instanceof Error ? err.message : "Could not inspect token",
    };
  }
}

export function getEffectiveMetaToken(): string {
  return getTokenInfo().token;
}

export async function resolveSyncAdAccounts(token: string): Promise<string[]> {
  const configured = getConfiguredAdAccounts();
  const explicit = configured.filter((a) => a.toLowerCase() !== "auto");

  if (configured.some((a) => a.toLowerCase() === "auto") || explicit.length === 0) {
    try {
      const nodes = await fetchAllGraphPages<{ id: string }>(
        `https://graph.facebook.com/${GRAPH_VERSION}/me/adaccounts?fields=id,name,account_status&limit=50`,
        token
      );
      const discovered = nodes.map((n) => n.id).filter(Boolean);
      return Array.from(new Set([...explicit, ...discovered]));
    } catch {
      return explicit;
    }
  }
  return explicit;
}

export function getSyncStatusInfo(): SyncStatusInfo {
  const db = getDb();
  const tokenInfo = getTokenInfo();
  const hasToken = Boolean(tokenInfo.token);
  const lastRun = db
    .prepare(
      `SELECT started_at, finished_at, status, ads_synced, error_message
       FROM sync_runs
       ORDER BY id DESC
       LIMIT 1`
    )
    .get() as
    | {
        started_at: string;
        finished_at: string | null;
        status: "success" | "error" | "running";
        ads_synced: number;
        error_message: string | null;
      }
    | undefined;

  let mode: SyncStatusInfo["mode"] = "missing_token";
  if (hasToken) {
    mode = lastRun?.status === "error" ? "error" : "connected";
  }

  const lastDriveSyncAt = getSetting("last_drive_sync_at", "").trim() || null;
  const lastDriveError = getSetting("last_drive_error", "").trim() || null;

  return {
    mode,
    hasMetaToken: hasToken,
    tokenSource: tokenInfo.source,
    adAccounts: getConfiguredAdAccounts(),
    driveFolderId: getConfiguredDriveFolderId(),
    driveConnected: Boolean(lastDriveSyncAt) && !lastDriveError,
    lastDriveSyncAt,
    lastDriveError,
    intervalMinutes: Math.max(1, Number(getSetting("sync_interval_minutes", "15")) || 15),
    includeGst: getSetting("include_gst", "false") === "true",
    gstPercent: Number(getSetting("gst_percent", "18")) || 18,
    lastSyncAt: lastRun?.finished_at || lastRun?.started_at || null,
    lastSyncStatus: lastRun ? lastRun.status : "never",
    lastSyncError: lastRun?.error_message || null,
    lastAdsSynced: lastRun?.ads_synced || 0,
  };
}

/** Runs an atomic single-flight sync against Meta Graph API v22.0. */
export async function runMetaSync(trigger: "manual" | "cron" = "manual"): Promise<SyncResult> {
  if (globalForSync.__twjSyncPromise) {
    return globalForSync.__twjSyncPromise;
  }

  const job = executeMetaSync(trigger).finally(() => {
    globalForSync.__twjSyncPromise = null;
  });
  globalForSync.__twjSyncPromise = job;
  return job;
}

async function executeMetaSync(
  trigger: "manual" | "cron",
  allowEnvFallback = true
): Promise<SyncResult> {
  const tokenInfo = getTokenInfo();
  const token = tokenInfo.token;

  if (!token) {
    return {
      ok: false,
      adsSynced: 0,
      accountsSynced: 0,
      error: "META_ACCESS_TOKEN is not set in server .env or Connections.",
    };
  }

  const accounts = await resolveSyncAdAccounts(token);
  if (accounts.length === 0) {
    return {
      ok: false,
      adsSynced: 0,
      accountsSynced: 0,
      error: "No Meta Ad Account IDs found for this token.",
    };
  }

  const db = getDb();
  const startedAt = new Date().toISOString();
  const runInfo = db
    .prepare(
      `INSERT INTO sync_runs (started_at, status, ads_synced, accounts_synced)
       VALUES (?, 'running', 0, 0)`
    )
    .run(startedAt);
  const runId = Number(runInfo.lastInsertRowid);

  const autoAssign = getSetting("auto_assign_from_name", "true") === "true";
  const lookbackDays = Math.min(180, Math.max(7, Number(process.env.SYNC_LOOKBACK_DAYS || 90)));

  let totalAdsSynced = 0;
  let totalAccountsSynced = 0;

  try {
    const upsertAd = db.prepare(`
      INSERT INTO ads (
        id, account_id, account_name, campaign_id, campaign_name,
        adset_id, adset_name, name, status, effective_status, display_status,
        assigned_role, assignment_source, creative_type, thumbnail_url,
        is_demo, created_time, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        account_id = excluded.account_id,
        account_name = excluded.account_name,
        campaign_id = excluded.campaign_id,
        campaign_name = excluded.campaign_name,
        adset_id = excluded.adset_id,
        adset_name = excluded.adset_name,
        name = excluded.name,
        status = excluded.status,
        effective_status = excluded.effective_status,
        display_status = excluded.display_status,
        assigned_role = CASE
          WHEN ads.assignment_source = 'manual' THEN ads.assigned_role
          WHEN excluded.assigned_role IS NOT NULL THEN excluded.assigned_role
          ELSE ads.assigned_role
        END,
        assignment_source = CASE
          WHEN ads.assignment_source = 'manual' THEN 'manual'
          WHEN excluded.assigned_role IS NOT NULL THEN excluded.assignment_source
          ELSE ads.assignment_source
        END,
        creative_type = excluded.creative_type,
        thumbnail_url = COALESCE(excluded.thumbnail_url, ads.thumbnail_url),
        is_demo = 0,
        updated_at = excluded.updated_at
    `);

    const upsertDaily = db.prepare(`
      INSERT INTO ad_daily_insights (
        ad_id, date, spend, impressions, inline_link_clicks,
        landing_page_views, purchases, purchase_value,
        video_3s_plays, video_thruplays, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(ad_id, date) DO UPDATE SET
        spend = excluded.spend,
        impressions = excluded.impressions,
        inline_link_clicks = excluded.inline_link_clicks,
        landing_page_views = excluded.landing_page_views,
        purchases = excluded.purchases,
        purchase_value = excluded.purchase_value,
        video_3s_plays = excluded.video_3s_plays,
        video_thruplays = excluded.video_thruplays,
        updated_at = excluded.updated_at
    `);

    for (const accountId of accounts) {
      // Fetch account label + timezone
      const acctRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${accountId}?fields=id,name,currency,timezone_name&access_token=${encodeURIComponent(token)}`,
        { cache: "no-store" }
      );
      const acctJson = (await acctRes.json()) as {
        name?: string;
        timezone_name?: string;
        error?: { message?: string };
      };
      if (!acctRes.ok || acctJson.error) {
        throw new Error(
          `Account ${accountId}: ${acctJson.error?.message || `HTTP ${acctRes.status}`}`
        );
      }
      const accountName = acctJson.name || accountId;
      const acctTz = acctJson.timezone_name || "Asia/Kolkata";

      const adsUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${accountId}/ads?fields=id,name,status,effective_status,created_time,campaign{id,name},adset{id,name},creative{object_type,thumbnail_url}&limit=200`;
      const adNodes = await fetchAllGraphPages<MetaAdApiNode>(adsUrl, token);

      const previousStatuses = new Map<string, string>();
      const existingRows = db
        .prepare("SELECT id, display_status FROM ads WHERE account_id = ? AND is_demo = 0")
        .all(accountId) as Array<{ id: string; display_status: string }>;
      for (const row of existingRows) {
        previousStatuses.set(row.id, row.display_status);
      }

      const now = new Date().toISOString();
      db.exec("BEGIN");
      try {
        for (const node of adNodes) {
          const displayStatus = mapDisplayStatus(node.effective_status, node.status);
          const detectedRole = autoAssign ? detectRoleFromAdName(node.name) : null;
          const creativeType = inferCreativeType(node.creative?.object_type, node.name);

          upsertAd.run(
            node.id,
            accountId,
            accountName,
            node.campaign?.id ?? null,
            node.campaign?.name ?? null,
            node.adset?.id ?? null,
            node.adset?.name ?? null,
            node.name,
            node.status,
            node.effective_status,
            displayStatus,
            detectedRole,
            detectedRole ? "auto" : null,
            creativeType,
            node.creative?.thumbnail_url ?? null,
            node.created_time ?? null,
            now
          );

          const prevStatus = previousStatuses.get(node.id);
          if (prevStatus && prevStatus !== displayStatus) {
            addNotification(
              "status",
              `${node.name} changed ${prevStatus} -> ${displayStatus}`,
              `${accountName} · Meta status ${node.effective_status}`
            );
          }
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }

      if (adNodes.length > 0 && acctJson.timezone_name) {
        setSetting("meta_account_timezone", acctJson.timezone_name);
      }

      const timeRange = JSON.stringify({
        since: shiftISTDate(-lookbackDays, acctTz),
        until: shiftISTDate(1, acctTz),
      });
      const insightsUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${accountId}/insights?level=ad&time_increment=1&time_range=${encodeURIComponent(timeRange)}&fields=ad_id,date_start,spend,impressions,inline_link_clicks,actions,action_values,video_thruplay_watched_actions&limit=500`;
      const insightNodes = await fetchAllGraphPages<MetaInsightApiNode>(insightsUrl, token);

      db.exec("BEGIN");
      try {
        for (const row of insightNodes) {
          if (!row.ad_id || !row.date_start) continue;

          // Only insert if ad exists in ads table (safety against deleted ads)
          const exists = db
            .prepare("SELECT 1 FROM ads WHERE id = ?")
            .get(row.ad_id);
          if (!exists) continue;

          const spend = Number(row.spend || 0) || 0;
          const impressions = Math.round(Number(row.impressions || 0) || 0);
          const clicks = Math.round(Number(row.inline_link_clicks || 0) || 0);
          const visits = Math.round(
            pickActionMetric(row.actions, ["landing_page_view", "omni_landing_page_view"])
          );
          const orders = Math.round(
            pickActionMetric(row.actions, [
              "omni_purchase",
              "purchase",
              "offsite_conversion.fb_pixel_purchase",
            ])
          );
          const revenue = pickActionMetric(row.action_values, [
            "omni_purchase",
            "purchase",
            "offsite_conversion.fb_pixel_purchase",
          ]);
          const plays3s = Math.round(pickActionMetric(row.actions, ["video_view"]));
          const thruplays = Math.round(
            pickActionMetric(row.video_thruplay_watched_actions, ["video_view"])
          );

          upsertDaily.run(
            row.ad_id,
            row.date_start,
            spend,
            impressions,
            clicks,
            visits,
            orders,
            revenue,
            plays3s,
            thruplays,
            now
          );
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }

      totalAdsSynced += adNodes.length;
      totalAccountsSynced += 1;
    }

    // Remove demo placeholder rows once real Meta ads exist
    if (totalAdsSynced > 0) {
      db.prepare("DELETE FROM ads WHERE is_demo = 1").run();
    }

    const finishedAt = new Date().toISOString();
    db.prepare(
      `UPDATE sync_runs
       SET finished_at = ?, status = 'success', ads_synced = ?, accounts_synced = ?
       WHERE id = ?`
    ).run(finishedAt, totalAdsSynced, totalAccountsSynced, runId);

    if (trigger === "manual") {
      addNotification(
        "sync",
        `Meta sync completed · ${totalAdsSynced} ads updated`,
        `${totalAccountsSynced} ad account(s) synced cleanly.`
      );
    }

    return { ok: true, adsSynced: totalAdsSynced, accountsSynced: totalAccountsSynced };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown Meta sync error";
    const envToken = process.env.META_ACCESS_TOKEN?.trim() || "";
    const isExpiredTokenErr =
      /session has expired|error validating access token|oauth/i.test(message);

    // If an expired token was manually saved in DB while a valid META_ACCESS_TOKEN exists in env,
    // clear the stale DB override and automatically recover without manual user intervention.
    if (allowEnvFallback && tokenInfo.source === "database" && envToken && envToken !== token && isExpiredTokenErr) {
      setSetting("meta_access_token", "");
      db.prepare("DELETE FROM sync_runs WHERE id = ?").run(runId);
      return executeMetaSync(trigger, false);
    }

    const finishedAt = new Date().toISOString();
    db.prepare(
      `UPDATE sync_runs
       SET finished_at = ?, status = 'error', ads_synced = ?, accounts_synced = ?, error_message = ?
       WHERE id = ?`
    ).run(finishedAt, totalAdsSynced, totalAccountsSynced, message, runId);

    addNotification("sync", "Meta sync error", message);
    return {
      ok: false,
      adsSynced: totalAdsSynced,
      accountsSynced: totalAccountsSynced,
      error: message,
    };
  }
}

/** Ensures a single background timer keeps syncing Meta continuously while the server runs. */
export function ensureBackgroundScheduler(): void {
  if (globalForSync.__twjSchedulerStarted) return;
  globalForSync.__twjSchedulerStarted = true;

  // Sync Drive DCT folder + Meta (if token set) immediately on boot.
  setTimeout(() => {
    void runDriveSync("cron");
    if (getEffectiveMetaToken()) {
      void runMetaSync("cron");
    }
  }, 1200).unref();

  // Check every 60s whether intervalMinutes has elapsed since last Drive/Meta sync.
  setInterval(() => {
    const intervalMs =
      Math.max(1, Number(getSetting("sync_interval_minutes", "15")) || 15) * 60 * 1000;
    const status = getSyncStatusInfo();

    const lastDriveMs = status.lastDriveSyncAt ? new Date(status.lastDriveSyncAt).getTime() : 0;
    if (!lastDriveMs || Date.now() - lastDriveMs >= intervalMs) {
      void runDriveSync("cron");
    }

    const token = getEffectiveMetaToken();
    if (!token) return;
    const lastMs = status.lastSyncAt ? new Date(status.lastSyncAt).getTime() : 0;
    if (!lastMs || Date.now() - lastMs >= intervalMs) {
      void runMetaSync("cron");
    }
  }, 60 * 1000).unref();
}

/**
 * Serverless-safe sync trigger: awaits initial hydration when local/ephemeral DB has no synced
 * records yet, and triggers background refresh when older than intervalMinutes.
 */
export async function ensureFreshSync(): Promise<void> {
  const db = getDb();
  const dctCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM dct_folders").get() as { cnt: number }
  ).cnt;
  const adCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM ads").get() as { cnt: number }
  ).cnt;

  const hasToken = Boolean(getEffectiveMetaToken());
  const status = getSyncStatusInfo();
  const intervalMs = Math.max(1, status.intervalMinutes) * 60 * 1000;

  const needsInitialDrive = dctCount === 0;
  const needsInitialMeta = hasToken && adCount === 0;

  if (needsInitialDrive || needsInitialMeta) {
    await Promise.all([
      needsInitialDrive ? runDriveSync("cron") : Promise.resolve(),
      needsInitialMeta ? runMetaSync("cron") : Promise.resolve(),
    ]);
    return;
  }

  const lastDriveMs = status.lastDriveSyncAt ? new Date(status.lastDriveSyncAt).getTime() : 0;
  if (!lastDriveMs || Date.now() - lastDriveMs >= intervalMs) {
    void runDriveSync("cron");
  }

  if (hasToken) {
    const lastMetaMs = status.lastSyncAt ? new Date(status.lastSyncAt).getTime() : 0;
    if (!lastMetaMs || Date.now() - lastMetaMs >= intervalMs) {
      void runMetaSync("cron");
    }
  }
}
