import { addNotification, detectRoleFromAdName, getDb, getSetting, setSetting } from "./db";
import type { DriveFileItem, RoleCode } from "./types";

export const DEFAULT_DRIVE_FOLDER_ID = "1Fd-c21h8CES0mZFWIFIApxXmDrXlVM9Q";

const globalForDrive = globalThis as unknown as {
  __twjDriveSyncPromise?: Promise<DriveSyncResult> | null;
};

export interface DriveSyncResult {
  ok: boolean;
  foldersSynced: number;
  error?: string;
}

interface ParsedDriveEntry {
  id: string;
  isFolder: boolean;
  href: string;
  title: string;
  modified: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\u202f/g, " ")
    .trim();
}

export function extractDriveFolderId(input: string | null | undefined): string {
  const raw = (input || "").trim();
  if (!raw) return DEFAULT_DRIVE_FOLDER_ID;
  const folderMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) return folderMatch[1];
  const idMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch?.[1]) return idMatch[1];
  if (/^[a-zA-Z0-9_-]{12,}$/.test(raw)) return raw;
  return DEFAULT_DRIVE_FOLDER_ID;
}

export function getConfiguredDriveFolderId(): string {
  const dbVal = getSetting("drive_folder_id", "").trim();
  const envVal = process.env.DRIVE_FOLDER_ID?.trim() || "";
  return extractDriveFolderId(dbVal || envVal || DEFAULT_DRIVE_FOLDER_ID);
}

/** Normalizes DCT labels (e.g., "DCT 1", "DCT#01", "DCT-01" -> "DCT 01") for reliable matching. */
export function normalizeDctCode(text: string): string | null {
  const match = text.match(/DCT\s*[-_#]?\s*(\d{1,4})/i);
  if (!match?.[1]) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  return `DCT ${String(num).padStart(2, "0")}`;
}

function parseStrategistTag(folderName: string): string | null {
  const match = folderName.match(/\((CS\s*\d+)\)/i);
  return match?.[1] ? match[1].replace(/\s+/g, "").toUpperCase() : null;
}

function classifyDriveFile(title: string, href: string): DriveFileItem["kind"] {
  const lower = title.toLowerCase();
  if (lower.includes("inspo")) return "inspo";
  if (/\.(mp4|mov|webm|m4v|mkv)$/i.test(lower)) return "video";
  if (
    href.includes("docs.google.com/document") ||
    /\.(pdf|docx?|txt)$/i.test(lower) ||
    lower.includes("script")
  ) {
    return "script";
  }
  return "other";
}

async function fetchEmbeddedFolderEntries(folderId: string): Promise<ParsedDriveEntry[]> {
  const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`;
  const res = await fetch(url, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    headers: {
      "User-Agent": "WellnessJournalAdTracker/1.0",
    },
  });

  if (!res.ok) {
    throw new Error(`Google Drive returned HTTP ${res.status} for folder ${folderId}`);
  }

  const html = await res.text();
  if (html.includes("ServiceLogin") || html.includes("accounts.google.com")) {
    throw new Error(
      `Google Drive folder ${folderId} requires sharing set to "Anyone with the link (Viewer)".`
    );
  }

  const re =
    /<div class="flip-entry"[^>]*id="entry-([^"]+)"[\s\S]*?href="([^"]+)"[\s\S]*?flip-entry-title">([^<]+)<\/div>[\s\S]*?flip-entry-last-modified"><div>([^<]*)</g;

  const entries: ParsedDriveEntry[] = [];
  for (const match of html.matchAll(re)) {
    const id = match[1];
    const href = decodeHtmlEntities(match[2]);
    const title = decodeHtmlEntities(match[3]);
    const modified = decodeHtmlEntities(match[4]);
    entries.push({
      id,
      isFolder: href.includes("/folders/"),
      href,
      title,
      modified,
    });
  }
  return entries;
}

export async function runDriveSync(trigger: "manual" | "cron" = "manual"): Promise<DriveSyncResult> {
  if (globalForDrive.__twjDriveSyncPromise) {
    return globalForDrive.__twjDriveSyncPromise;
  }

  const job = executeDriveSync(trigger).finally(() => {
    globalForDrive.__twjDriveSyncPromise = null;
  });
  globalForDrive.__twjDriveSyncPromise = job;
  return job;
}

async function executeDriveSync(trigger: "manual" | "cron"): Promise<DriveSyncResult> {
  const rootFolderId = getConfiguredDriveFolderId();
  const db = getDb();

  try {
    const rootEntries = await fetchEmbeddedFolderEntries(rootFolderId);
    const subfolders = rootEntries.filter((e) => e.isFolder);
    const existingRows = db
      .prepare("SELECT id, has_video FROM dct_folders")
      .all() as Array<{ id: string; has_video: number }>;
    const previousMap = new Map(existingRows.map((r) => [r.id, Boolean(r.has_video)]));

    const now = new Date().toISOString();
    const upsertFolder = db.prepare(`
      INSERT INTO dct_folders (
        id, name, dct_code, strategist_tag, assigned_role, assignment_source,
        drive_url, last_modified, files_json, has_video, has_script, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        dct_code = excluded.dct_code,
        strategist_tag = excluded.strategist_tag,
        assigned_role = CASE
          WHEN dct_folders.assignment_source = 'manual' THEN dct_folders.assigned_role
          ELSE excluded.assigned_role
        END,
        assignment_source = CASE
          WHEN dct_folders.assignment_source = 'manual' THEN 'manual'
          ELSE excluded.assignment_source
        END,
        drive_url = excluded.drive_url,
        last_modified = excluded.last_modified,
        files_json = excluded.files_json,
        has_video = excluded.has_video,
        has_script = excluded.has_script,
        updated_at = excluded.updated_at
    `);

    const folderPayloads: Array<{
      folder: ParsedDriveEntry;
      dctCode: string;
      strategistTag: string | null;
      roleFromName: RoleCode | null;
      files: DriveFileItem[];
      hasVideo: boolean;
      hasScript: boolean;
    }> = [];

    for (const folder of subfolders) {
      const childEntries = await fetchEmbeddedFolderEntries(folder.id);
      const files: DriveFileItem[] = childEntries
        .filter((c) => !c.isFolder)
        .map((c) => ({
          id: c.id,
          title: c.title,
          href: c.href,
          modified: c.modified,
          kind: classifyDriveFile(c.title, c.href),
        }));

      const dctCode = normalizeDctCode(folder.title) || folder.title;
      const strategistTag = parseStrategistTag(folder.title);
      const roleFromName = detectRoleFromAdName(folder.title);
      const hasVideo = files.some((f) => f.kind === "video");
      const hasScript = files.some((f) => f.kind === "script");

      folderPayloads.push({
        folder,
        dctCode,
        strategistTag,
        roleFromName,
        files,
        hasVideo,
        hasScript,
      });
    }

    db.exec("BEGIN");
    try {
      const seenIds: string[] = [];
      for (const item of folderPayloads) {
        seenIds.push(item.folder.id);
        upsertFolder.run(
          item.folder.id,
          item.folder.title,
          item.dctCode,
          item.strategistTag,
          item.roleFromName,
          item.roleFromName ? "drive" : null,
          item.folder.href,
          item.folder.modified || null,
          JSON.stringify(item.files),
          item.hasVideo ? 1 : 0,
          item.hasScript ? 1 : 0,
          now
        );

        const hadVideoBefore = previousMap.get(item.folder.id);
        if (hadVideoBefore === undefined) {
          addNotification(
            "sync",
            `Drive synced ${item.dctCode} (${item.folder.title})`,
            `${item.files.length} file(s) found in Google Drive DCT folder.`
          );
        } else if (!hadVideoBefore && item.hasVideo) {
          addNotification(
            "winner",
            `${item.dctCode} edited video uploaded in Drive`,
            item.roleFromName ? `Tagged ${item.roleFromName}` : undefined
          );
        }
      }

      if (seenIds.length > 0) {
        const placeholders = seenIds.map(() => "?").join(", ");
        db.prepare(`DELETE FROM dct_folders WHERE id NOT IN (${placeholders})`).run(...seenIds);
      } else {
        db.prepare("DELETE FROM dct_folders").run();
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    setSetting("last_drive_sync_at", now);
    setSetting("last_drive_error", "");

    if (trigger === "manual") {
      addNotification(
        "sync",
        `Google Drive DCT sync complete · ${folderPayloads.length} batch(es)`,
        `Synced live from folder ${rootFolderId}`
      );
    }

    return { ok: true, foldersSynced: folderPayloads.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Google Drive sync error";
    setSetting("last_drive_error", message);
    return { ok: false, foldersSynced: 0, error: message };
  }
}
