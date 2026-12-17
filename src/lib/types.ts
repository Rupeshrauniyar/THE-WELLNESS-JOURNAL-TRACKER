export type RoleCode = "ED1" | "ED2" | "ED3";

export type DisplayStatus = "Live" | "Paused" | "Off";

export type DatePreset =
  | "today"
  | "yesterday"
  | "7d"
  | "30d"
  | "this_month"
  | "last_month"
  | "lifetime"
  | "custom";

export interface RoleRecord {
  code: RoleCode;
  name: string;
  title: string;
  canAssign: boolean;
  canConfigure: boolean;
  avatarColor: string;
}

export interface AdRow {
  id: string;
  accountId: string;
  accountName: string;
  campaignId: string | null;
  campaignName: string | null;
  adsetId: string | null;
  adsetName: string | null;
  name: string;
  status: string;
  effectiveStatus: string;
  displayStatus: DisplayStatus;
  assignedRole: RoleCode | null;
  assignmentSource: "manual" | "auto" | null;
  creativeType: "Video" | "Static" | "Carousel" | "Dynamic";
  spend: number;
  impressions: number;
  clicks: number;
  visits: number;
  orders: number;
  revenue: number;
  cac: number | null;
  roas: number;
  hookRate: number | null;
  holdRate: number | null;
  ctr: number | null;
  updatedAt: string;
}

export interface RoleLeaderboardRow {
  code: RoleCode;
  name: string;
  title: string;
  avatarColor: string;
  totalAds: number;
  liveAds: number;
  totalSpend: number;
  winningSpend: number;
  orders: number;
  visits: number;
  revenue: number;
  roas: number;
  cac: number | null;
  bestAdName: string | null;
  bestAdRoas: number | null;
}

export interface DashboardSummary {
  totalAds: number;
  liveAds: number;
  pausedAds: number;
  offAds: number;
  spend: number;
  orders: number;
  visits: number;
  revenue: number;
  cac: number | null;
  roas: number;
  hookRate: number | null;
  holdRate: number | null;
  ctr: number | null;
}

export interface NotificationItem {
  id: number;
  kind: "status" | "winner" | "role" | "sync" | "order";
  title: string;
  detail: string | null;
  createdAt: string;
  isRead: boolean;
}

export interface DriveFileItem {
  id: string;
  title: string;
  href: string;
  modified: string;
  kind: "video" | "script" | "inspo" | "other";
}

export interface DctBatchRow {
  id: string;
  name: string;
  dctCode: string;
  strategistTag: string | null;
  assignedRole: RoleCode | null;
  assignmentSource: "manual" | "drive" | null;
  driveUrl: string;
  lastModified: string | null;
  files: DriveFileItem[];
  hasVideo: boolean;
  hasScript: boolean;
  pipelineStatus: "Live in Meta" | "Paused in Meta" | "Video Ready" | "In Editing" | "Needs Editor";
  linkedAdsCount: number;
  liveAdsCount: number;
  spend: number;
  orders: number;
  visits: number;
  roas: number;
  updatedAt: string;
}

export interface SyncStatusInfo {
  mode: "connected" | "error" | "missing_token";
  hasMetaToken: boolean;
  tokenSource: "env" | "database" | "none";
  adAccounts: string[];
  driveFolderId: string;
  driveConnected: boolean;
  lastDriveSyncAt: string | null;
  lastDriveError: string | null;
  intervalMinutes: number;
  includeGst: boolean;
  gstPercent: number;
  lastSyncAt: string | null;
  lastSyncStatus: "success" | "error" | "running" | "never";
  lastSyncError: string | null;
  lastAdsSynced: number;
}

export interface DashboardPayload {
  user: RoleRecord;
  roles: RoleRecord[];
  sync: SyncStatusInfo;
  dateRange: {
    preset: DatePreset;
    from: string;
    to: string;
    label: string;
  };
  summary: DashboardSummary;
  topAds: AdRow[];
  teamPerformance: RoleLeaderboardRow[];
  dctBatches: DctBatchRow[];
  ads: AdRow[];
  notifications: NotificationItem[];
}
