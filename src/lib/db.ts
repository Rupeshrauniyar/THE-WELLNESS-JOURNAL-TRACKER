import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { RoleCode, RoleRecord } from "./types";

const globalForDb = globalThis as unknown as {
  __twjTrackerDb?: DatabaseSync;
};

function isServerlessReadOnlyHost(): boolean {
  return (
    Boolean(
      process.env.VERCEL ||
        process.env.VERCEL_ENV ||
        process.env.AWS_LAMBDA_FUNCTION_NAME ||
        process.env.NOW_REGION
    ) || process.cwd().startsWith("/var/task")
  );
}

function getFallbackTmpDbPath(): string {
  return path.join(os.tmpdir(), "twj-ad-tracker", "tracker.db");
}

function getDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) {
    const resolved = path.isAbsolute(configured)
      ? configured
      : path.resolve(process.cwd(), configured);
    // Prevent read-only /var/task writes on Vercel if DATABASE_PATH is relative like ./data/tracker.db
    if (isServerlessReadOnlyHost() && resolved.startsWith("/var/task")) {
      return getFallbackTmpDbPath();
    }
    return resolved;
  }
  if (isServerlessReadOnlyHost()) {
    return getFallbackTmpDbPath();
  }
  return path.resolve(process.cwd(), "data", "tracker.db");
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(passcode, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPasscode(passcode: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(passcode, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/** Auto-detects ED1 / ED2 / ED3 from Meta ad names when no manual override exists. */
export function detectRoleFromAdName(adName: string): RoleCode | null {
  const upper = adName.toUpperCase();
  if (/(^|[^A-Z0-9])ED\s*[-_#]?\s*1([^0-9]|$)|\bAMAR\b/.test(upper)) return "ED1";
  if (/(^|[^A-Z0-9])ED\s*[-_#]?\s*2([^0-9]|$)|\bRUPESH\b/.test(upper)) return "ED2";
  if (/(^|[^A-Z0-9])ED\s*[-_#]?\s*3([^0-9]|$)|\bKRISHNA\b/.test(upper)) return "ED3";
  return null;
}

function createSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS roles (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      passcode_hash TEXT NOT NULL,
      can_assign INTEGER NOT NULL DEFAULT 1,
      can_configure INTEGER NOT NULL DEFAULT 0,
      avatar_color TEXT NOT NULL DEFAULT '#8b5cf6',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ads (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      account_name TEXT NOT NULL,
      campaign_id TEXT,
      campaign_name TEXT,
      adset_id TEXT,
      adset_name TEXT,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      effective_status TEXT NOT NULL,
      display_status TEXT NOT NULL,
      assigned_role TEXT REFERENCES roles(code) ON DELETE SET NULL,
      assignment_source TEXT,
      creative_type TEXT NOT NULL DEFAULT 'Video',
      thumbnail_url TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_time TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ad_daily_insights (
      ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      spend REAL NOT NULL DEFAULT 0,
      impressions INTEGER NOT NULL DEFAULT 0,
      inline_link_clicks INTEGER NOT NULL DEFAULT 0,
      landing_page_views INTEGER NOT NULL DEFAULT 0,
      purchases INTEGER NOT NULL DEFAULT 0,
      purchase_value REAL NOT NULL DEFAULT 0,
      video_3s_plays INTEGER NOT NULL DEFAULT 0,
      video_thruplays INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (ad_id, date)
    );

    CREATE INDEX IF NOT EXISTS idx_insights_date ON ad_daily_insights(date);
    CREATE INDEX IF NOT EXISTS idx_ads_role ON ads(assigned_role);
    CREATE INDEX IF NOT EXISTS idx_ads_status ON ads(display_status);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sync_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      status TEXT NOT NULL,
      ads_synced INTEGER NOT NULL DEFAULT 0,
      accounts_synced INTEGER NOT NULL DEFAULT 0,
      error_message TEXT
    );

    CREATE TABLE IF NOT EXISTS store_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      order_id TEXT,
      ad_id TEXT,
      utm_content TEXT,
      amount REAL NOT NULL DEFAULT 0,
      customer_email TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dct_folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      dct_code TEXT NOT NULL,
      strategist_tag TEXT,
      assigned_role TEXT REFERENCES roles(code) ON DELETE SET NULL,
      assignment_source TEXT,
      drive_url TEXT NOT NULL,
      last_modified TEXT,
      files_json TEXT NOT NULL DEFAULT '[]',
      has_video INTEGER NOT NULL DEFAULT 0,
      has_script INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);
}

function seedDefaults(db: DatabaseSync): void {
  const now = new Date().toISOString();

  const existingRoleCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM roles").get() as { cnt: number }
  ).cnt;

  if (existingRoleCount === 0) {
    const insertRole = db.prepare(`
      INSERT INTO roles (code, name, title, passcode_hash, can_assign, can_configure, avatar_color, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const ed1Code = process.env.PASSCODE_ED1?.trim() || "amar07";
    const ed2Code = process.env.PASSCODE_ED2?.trim() || "rupesh11";
    const ed3Code = process.env.PASSCODE_ED3?.trim() || "krishna08";

    insertRole.run("ED1", "Amar", "Editor", hashPasscode(ed1Code), 1, 0, "#7c3aed", now);
    insertRole.run("ED2", "Rupesh", "Lead Editor", hashPasscode(ed2Code), 1, 1, "#a855f7", now);
    insertRole.run("ED3", "Krishna", "Editor", hashPasscode(ed3Code), 1, 0, "#6366f1", now);
  } else {
    // Sync ED1 / ED2 / ED3 passcodes from .env overrides when configured.
    const envRoleOverrides: Array<[RoleCode, string | undefined]> = [
      ["ED1", process.env.PASSCODE_ED1?.trim()],
      ["ED2", process.env.PASSCODE_ED2?.trim()],
      ["ED3", process.env.PASSCODE_ED3?.trim()],
    ];
    for (const [code, configuredPass] of envRoleOverrides) {
      if (!configuredPass) continue;
      const existing = db
        .prepare("SELECT passcode_hash FROM roles WHERE code = ?")
        .get(code) as { passcode_hash: string } | undefined;
      if (existing && !verifyPasscode(configuredPass, existing.passcode_hash)) {
        db.prepare("UPDATE roles SET passcode_hash = ? WHERE code = ?").run(
          hashPasscode(configuredPass),
          code
        );
      }
    }
  }

  const upsertSetting = db.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value, updated_at)
    VALUES (?, ?, ?)
  `);

  const envAccounts = (
    process.env.META_AD_ACCOUNTS?.trim() || "act_1465805651569000,act_1048790464207342"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.toLowerCase() === "auto" || s.startsWith("act_") ? s : `act_${s}`));

  // Keep DB override blank unless set explicitly via UI, so server env META_ACCESS_TOKEN takes effect seamlessly.
  upsertSetting.run("meta_access_token", "", now);
  upsertSetting.run("meta_ad_accounts", JSON.stringify(envAccounts), now);
  upsertSetting.run("sync_interval_minutes", process.env.SYNC_INTERVAL_MINUTES || "15", now);
  upsertSetting.run("include_gst", "false", now);
  upsertSetting.run("gst_percent", "18", now);
  upsertSetting.run("auto_assign_from_name", "true", now);
  upsertSetting.run("site_url", process.env.SITE_URL || "https://thewellnessjournal.shop", now);
  upsertSetting.run(
    "drive_folder_id",
    process.env.DRIVE_FOLDER_ID?.trim() || "1Fd-c21h8CES0mZFWIFIApxXmDrXlVM9Q",
    now
  );

  // Clean out any legacy placeholder rows so only genuine dynamic Meta data is shown.
  db.exec(`
    DELETE FROM ads WHERE is_demo = 1;
    DELETE FROM notifications WHERE title LIKE 'Sample snapshot%' OR title LIKE 'ED2 Rupesh · DCT#01-ED2%';
  `);
}

export function getDb(): DatabaseSync {
  if (globalForDb.__twjTrackerDb) {
    return globalForDb.__twjTrackerDb;
  }
  const primaryPath = getDatabasePath();
  let db: DatabaseSync;
  try {
    fs.mkdirSync(path.dirname(primaryPath), { recursive: true });
    db = new DatabaseSync(primaryPath);
  } catch (err) {
    const fallbackPath = getFallbackTmpDbPath();
    if (primaryPath === fallbackPath) {
      throw err;
    }
    fs.mkdirSync(path.dirname(fallbackPath), { recursive: true });
    db = new DatabaseSync(fallbackPath);
  }
  createSchema(db);
  seedDefaults(db);
  globalForDb.__twjTrackerDb = db;
  return db;
}

export function getSetting(key: string, fallback = ""): string {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, new Date().toISOString());
}

export function listRoles(): RoleRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT code, name, title, can_assign, can_configure, avatar_color
       FROM roles
       ORDER BY code ASC`
    )
    .all() as Array<{
    code: RoleCode;
    name: string;
    title: string;
    can_assign: number;
    can_configure: number;
    avatar_color: string;
  }>;

  return rows.map((r) => ({
    code: r.code,
    name: r.name,
    title: r.title,
    canAssign: Boolean(r.can_assign),
    canConfigure: Boolean(r.can_configure),
    avatarColor: r.avatar_color,
  }));
}

export function addNotification(
  kind: "status" | "winner" | "role" | "sync" | "order",
  title: string,
  detail?: string
): void {
  const db = getDb();
  db.prepare(
    "INSERT INTO notifications (kind, title, detail, created_at, is_read) VALUES (?, ?, ?, ?, 0)"
  ).run(kind, title, detail ?? null, new Date().toISOString());

  // Trim older notifications cleanly beyond 100 entries.
  db.prepare(
    `DELETE FROM notifications
     WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 100)`
  ).run();
}
