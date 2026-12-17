import { resolveDateRange } from "./dates";
import { getDb, getSetting, listRoles } from "./db";
import { normalizeDctCode } from "./drive-sync";
import { getSyncStatusInfo } from "./meta-sync";
import type {
  AdRow,
  DashboardPayload,
  DashboardSummary,
  DctBatchRow,
  DriveFileItem,
  NotificationItem,
  RoleCode,
  RoleLeaderboardRow,
  RoleRecord,
} from "./types";

interface AggregatedAdDbRow {
  id: string;
  account_id: string;
  account_name: string;
  campaign_id: string | null;
  campaign_name: string | null;
  adset_id: string | null;
  adset_name: string | null;
  name: string;
  status: string;
  effective_status: string;
  display_status: "Live" | "Paused" | "Off";
  assigned_role: RoleCode | null;
  assignment_source: "manual" | "auto" | null;
  creative_type: "Video" | "Static" | "Carousel" | "Dynamic";
  updated_at: string;
  raw_spend: number;
  impressions: number;
  clicks: number;
  visits: number;
  orders: number;
  revenue: number;
  plays3s: number;
  thruplays: number;
}

interface DctFolderDbRow {
  id: string;
  name: string;
  dct_code: string;
  strategist_tag: string | null;
  assigned_role: RoleCode | null;
  assignment_source: "manual" | "drive" | null;
  drive_url: string;
  last_modified: string | null;
  files_json: string;
  has_video: number;
  has_script: number;
  updated_at: string;
}

export function buildDashboardPayload(
  user: RoleRecord,
  options?: {
    preset?: string | null;
    from?: string | null;
    to?: string | null;
  }
): DashboardPayload {
  const db = getDb();
  const roles = listRoles();
  const sync = getSyncStatusInfo();
  const dateRange = resolveDateRange(
    options?.preset,
    options?.from,
    options?.to,
    getSetting("meta_account_timezone", "Asia/Kolkata")
  );
  const spendMultiplier = sync.includeGst ? 1 + sync.gstPercent / 100 : 1;

  // Query exclusively real Meta-synced ads (zero fake placeholder data).
  const rows = db
    .prepare(
      `SELECT
        a.id,
        a.account_id,
        a.account_name,
        a.campaign_id,
        a.campaign_name,
        a.adset_id,
        a.adset_name,
        a.name,
        a.status,
        a.effective_status,
        a.display_status,
        a.assigned_role,
        a.assignment_source,
        a.creative_type,
        a.updated_at,
        COALESCE(SUM(i.spend), 0) AS raw_spend,
        COALESCE(SUM(i.impressions), 0) AS impressions,
        COALESCE(SUM(i.inline_link_clicks), 0) AS clicks,
        COALESCE(SUM(i.landing_page_views), 0) AS visits,
        COALESCE(SUM(i.purchases), 0) AS orders,
        COALESCE(SUM(i.purchase_value), 0) AS revenue,
        COALESCE(SUM(i.video_3s_plays), 0) AS plays3s,
        COALESCE(SUM(i.video_thruplays), 0) AS thruplays
      FROM ads a
      LEFT JOIN ad_daily_insights i
        ON i.ad_id = a.id
        AND i.date >= ?
        AND i.date <= ?
      WHERE a.is_demo = 0
      GROUP BY a.id
      ORDER BY raw_spend DESC, a.updated_at DESC`
    )
    .all(dateRange.from, dateRange.to) as unknown as AggregatedAdDbRow[];

  const dctDbRows = db
    .prepare(
      `SELECT
        id, name, dct_code, strategist_tag, assigned_role, assignment_source,
        drive_url, last_modified, files_json, has_video, has_script, updated_at
      FROM dct_folders
      ORDER BY dct_code ASC, name ASC`
    )
    .all() as unknown as DctFolderDbRow[];

  const dctRoleByCode = new Map<string, RoleCode>();
  for (const dct of dctDbRows) {
    if (dct.assigned_role && !dctRoleByCode.has(dct.dct_code)) {
      dctRoleByCode.set(dct.dct_code, dct.assigned_role);
    }
  }

  const ads: AdRow[] = rows.map((row) => {
    const spend = row.raw_spend * spendMultiplier;
    const impressions = Number(row.impressions) || 0;
    const clicks = Number(row.clicks) || 0;
    const visits = Number(row.visits) || 0;
    const orders = Number(row.orders) || 0;
    const revenue = Number(row.revenue) || 0;
    const plays3s = Number(row.plays3s) || 0;
    const thruplays = Number(row.thruplays) || 0;

    const matchedDct =
      normalizeDctCode(row.name) || (row.adset_name ? normalizeDctCode(row.adset_name) : null);
    const inheritedRole = matchedDct ? dctRoleByCode.get(matchedDct) ?? null : null;

    return {
      id: row.id,
      accountId: row.account_id,
      accountName: row.account_name,
      campaignId: row.campaign_id,
      campaignName: row.campaign_name,
      adsetId: row.adset_id,
      adsetName: row.adset_name,
      name: row.name,
      status: row.status,
      effectiveStatus: row.effective_status,
      displayStatus: row.display_status,
      assignedRole: row.assigned_role ?? inheritedRole,
      assignmentSource: row.assignment_source,
      creativeType: row.creative_type,
      spend,
      impressions,
      clicks,
      visits,
      orders,
      revenue,
      cac: orders > 0 ? spend / orders : null,
      roas: spend > 0 ? revenue / spend : 0,
      hookRate:
        impressions > 0 && plays3s > 0
          ? (plays3s / impressions) * 100
          : null,
      holdRate:
        impressions > 0 && thruplays > 0
          ? (thruplays / impressions) * 100
          : null,
      ctr: impressions > 0 ? (clicks / impressions) * 100 : null,
      updatedAt: row.updated_at,
    };
  });

  // Aggregate totals across all ads
  let totalSpend = 0;
  let totalOrders = 0;
  let totalVisits = 0;
  let totalRevenue = 0;
  let totalImpressions = 0;
  let totalClicks = 0;
  let videoImpressions = 0;
  let totalPlays3s = 0;
  let totalThruplays = 0;
  let liveAds = 0;
  let pausedAds = 0;
  let offAds = 0;

  for (let idx = 0; idx < ads.length; idx++) {
    const ad = ads[idx];
    const raw = rows[idx];
    totalSpend += ad.spend;
    totalOrders += ad.orders;
    totalVisits += ad.visits;
    totalRevenue += ad.revenue;
    totalImpressions += ad.impressions;
    totalClicks += ad.clicks;
    if (ad.displayStatus === "Live") liveAds++;
    else if (ad.displayStatus === "Paused") pausedAds++;
    else offAds++;

    if (raw.plays3s > 0) {
      videoImpressions += ad.impressions;
      totalPlays3s += raw.plays3s;
      totalThruplays += raw.thruplays;
    }
  }

  const summary: DashboardSummary = {
    totalAds: ads.length,
    liveAds,
    pausedAds,
    offAds,
    spend: totalSpend,
    orders: totalOrders,
    visits: totalVisits,
    revenue: totalRevenue,
    cac: totalOrders > 0 ? totalSpend / totalOrders : null,
    roas: totalSpend > 0 ? totalRevenue / totalSpend : 0,
    hookRate: videoImpressions > 0 ? (totalPlays3s / videoImpressions) * 100 : null,
    holdRate: videoImpressions > 0 ? (totalThruplays / videoImpressions) * 100 : null,
    ctr: totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : null,
  };

  // Top 3 Ads: prioritize ROAS >= 1.5 sorted by spend, fallback to top spenders if none >= 1.5
  const qualifying = ads.filter((a) => a.roas >= 1.5 && a.spend > 0);
  const topAdsPool = qualifying.length >= 3 ? qualifying : ads.filter((a) => a.spend > 0);
  const topAds = [...topAdsPool].sort((a, b) => b.spend - a.spend).slice(0, 3);

  // Team Performance ranked leaderboard for ED1 (Amar), ED2 (Rupesh), ED3 (Krishna)
  const teamPerformance: RoleLeaderboardRow[] = roles
    .map((role) => {
      const roleAds = ads.filter((a) => a.assignedRole === role.code);
      const roleSpend = roleAds.reduce((sum, a) => sum + a.spend, 0);
      const winningSpend = roleAds
        .filter((a) => a.roas >= 1.5)
        .reduce((sum, a) => sum + a.spend, 0);
      const roleOrders = roleAds.reduce((sum, a) => sum + a.orders, 0);
      const roleVisits = roleAds.reduce((sum, a) => sum + a.visits, 0);
      const roleRevenue = roleAds.reduce((sum, a) => sum + a.revenue, 0);
      const bestAd = [...roleAds].sort((a, b) => b.spend - a.spend)[0] ?? null;

      return {
        code: role.code,
        name: role.name,
        title: role.title,
        avatarColor: role.avatarColor,
        totalAds: roleAds.length,
        liveAds: roleAds.filter((a) => a.displayStatus === "Live").length,
        totalSpend: roleSpend,
        winningSpend,
        orders: roleOrders,
        visits: roleVisits,
        revenue: roleRevenue,
        roas: roleSpend > 0 ? roleRevenue / roleSpend : 0,
        cac: roleOrders > 0 ? roleSpend / roleOrders : null,
        bestAdName: bestAd?.name ?? null,
        bestAdRoas: bestAd?.roas ?? null,
      };
    })
    .sort((a, b) => b.winningSpend - a.winningSpend || b.totalSpend - a.totalSpend);

  const dctBatches: DctBatchRow[] = dctDbRows.map((dct) => {
    let files: DriveFileItem[] = [];
    try {
      const parsed = JSON.parse(dct.files_json);
      if (Array.isArray(parsed)) files = parsed;
    } catch {
      files = [];
    }

    const matchingAds = ads.filter((ad) => {
      const codeFromAd = normalizeDctCode(ad.name);
      const codeFromAdset = ad.adsetName ? normalizeDctCode(ad.adsetName) : null;
      return codeFromAd === dct.dct_code || codeFromAdset === dct.dct_code;
    });

    const liveAdsCount = matchingAds.filter((a) => a.displayStatus === "Live").length;
    const pausedAdsCount = matchingAds.filter((a) => a.displayStatus === "Paused").length;
    const dctSpend = matchingAds.reduce((acc, a) => acc + a.spend, 0);
    const dctOrders = matchingAds.reduce((acc, a) => acc + a.orders, 0);
    const dctVisits = matchingAds.reduce((acc, a) => acc + a.visits, 0);
    const dctRevenue = matchingAds.reduce((acc, a) => acc + a.revenue, 0);

    let pipelineStatus: DctBatchRow["pipelineStatus"] = "In Editing";
    if (liveAdsCount > 0) pipelineStatus = "Live in Meta";
    else if (pausedAdsCount > 0 || matchingAds.length > 0) pipelineStatus = "Paused in Meta";
    else if (dct.has_video) pipelineStatus = "Video Ready";
    else if (!dct.assigned_role) pipelineStatus = "Needs Editor";

    return {
      id: dct.id,
      name: dct.name,
      dctCode: dct.dct_code,
      strategistTag: dct.strategist_tag,
      assignedRole: dct.assigned_role,
      assignmentSource: dct.assignment_source,
      driveUrl: dct.drive_url,
      lastModified: dct.last_modified,
      files,
      hasVideo: Boolean(dct.has_video),
      hasScript: Boolean(dct.has_script),
      pipelineStatus,
      linkedAdsCount: matchingAds.length,
      liveAdsCount,
      spend: dctSpend,
      orders: dctOrders,
      visits: dctVisits,
      roas: dctSpend > 0 ? dctRevenue / dctSpend : 0,
      updatedAt: dct.updated_at,
    };
  });

  const notificationsRows = db
    .prepare(
      `SELECT id, kind, title, detail, created_at, is_read
       FROM notifications
       ORDER BY id DESC
       LIMIT 30`
    )
    .all() as Array<{
    id: number;
    kind: NotificationItem["kind"];
    title: string;
    detail: string | null;
    created_at: string;
    is_read: number;
  }>;

  const notifications: NotificationItem[] = notificationsRows.map((n) => ({
    id: n.id,
    kind: n.kind,
    title: n.title,
    detail: n.detail,
    createdAt: n.created_at,
    isRead: Boolean(n.is_read),
  }));

  return {
    user,
    roles,
    sync,
    dateRange,
    summary,
    topAds,
    teamPerformance,
    dctBatches,
    ads,
    notifications,
  };
}
