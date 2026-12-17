import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  addNotification,
  getDb,
  getSetting,
  hashPasscode,
  listRoles,
  setSetting,
} from "@/lib/db";
import { extractDriveFolderId, getConfiguredDriveFolderId } from "@/lib/drive-sync";
import { getConfiguredAdAccounts, getTokenInfo, inspectMetaToken } from "@/lib/meta-sync";
import type { RoleCode } from "@/lib/types";

export const dynamic = "force-dynamic";

function maskToken(token: string): string {
  if (!token) return "";
  if (token.length <= 12) return "••••••••";
  return `${token.slice(0, 6)}••••••••${token.slice(-6)}`;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const tokenInfo = getTokenInfo();
  const tokenHealth = tokenInfo.token ? await inspectMetaToken(tokenInfo.token) : null;
  return NextResponse.json({
    ok: true,
    settings: {
      hasMetaToken: Boolean(tokenInfo.token),
      tokenSource: tokenInfo.source,
      tokenHealth,
      metaTokenMasked: maskToken(tokenInfo.token),
      metaAdAccounts: getConfiguredAdAccounts(),
      driveFolderId: getConfiguredDriveFolderId(),
      syncIntervalMinutes: Math.max(1, Number(getSetting("sync_interval_minutes", "15")) || 15),
      includeGst: getSetting("include_gst", "false") === "true",
      gstPercent: Number(getSetting("gst_percent", "18")) || 18,
      autoAssignFromName: getSetting("auto_assign_from_name", "true") === "true",
      siteUrl: getSetting("site_url", "https://thewellnessjournal.shop"),
      roles: listRoles(),
    },
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!user.canConfigure) {
    return NextResponse.json(
      { ok: false, error: "Only Lead Editor / Admin (ED2) can modify connection settings." },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    metaAccessToken?: string;
    clearMetaToken?: boolean;
    metaAdAccounts?: string[] | string;
    driveFolderId?: string;
    syncIntervalMinutes?: number;
    includeGst?: boolean;
    gstPercent?: number;
    autoAssignFromName?: boolean;
    siteUrl?: string;
    roleUpdates?: Array<{
      code: RoleCode;
      name?: string;
      canAssign?: boolean;
      newPasscode?: string;
    }>;
  } | null;

  if (!body) {
    return NextResponse.json({ ok: false, error: "Invalid request payload" }, { status: 400 });
  }

  let tokenWarning: string | null = null;
  if (body.clearMetaToken) {
    setSetting("meta_access_token", "");
  } else if (
    typeof body.metaAccessToken === "string" &&
    body.metaAccessToken.trim() &&
    !body.metaAccessToken.includes("••••")
  ) {
    const candidate = body.metaAccessToken.trim();
    const check = await inspectMetaToken(candidate);
    if (!check.isValid) {
      return NextResponse.json(
        {
          ok: false,
          error: `Rejected invalid or expired Meta token: ${
            check.error || "Please paste your Never-Expiring System User token."
          }`,
        },
        { status: 400 }
      );
    }
    if (!check.neverExpires) {
      tokenWarning =
        "Warning: This is a temporary User token that will expire. Generate a System User token with expiration set to Never.";
    }
    setSetting("meta_access_token", candidate);
  }

  if (body.metaAdAccounts !== undefined) {
    const rawList = Array.isArray(body.metaAdAccounts)
      ? body.metaAdAccounts
      : String(body.metaAdAccounts).split(/[,\n]/);
    const cleaned = rawList
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (s.toLowerCase() === "auto" || s.startsWith("act_") ? s : `act_${s}`));
    setSetting("meta_ad_accounts", JSON.stringify(Array.from(new Set(cleaned))));
  }

  if (typeof body.driveFolderId === "string" && body.driveFolderId.trim()) {
    setSetting("drive_folder_id", extractDriveFolderId(body.driveFolderId));
  }

  if (typeof body.syncIntervalMinutes === "number" && Number.isFinite(body.syncIntervalMinutes)) {
    const clamped = Math.min(120, Math.max(1, Math.round(body.syncIntervalMinutes)));
    setSetting("sync_interval_minutes", String(clamped));
  }

  if (typeof body.includeGst === "boolean") {
    setSetting("include_gst", body.includeGst ? "true" : "false");
  }

  if (typeof body.gstPercent === "number" && Number.isFinite(body.gstPercent)) {
    const clamped = Math.min(35, Math.max(0, body.gstPercent));
    setSetting("gst_percent", String(clamped));
  }

  if (typeof body.autoAssignFromName === "boolean") {
    setSetting("auto_assign_from_name", body.autoAssignFromName ? "true" : "false");
  }

  if (typeof body.siteUrl === "string" && body.siteUrl.trim()) {
    setSetting("site_url", body.siteUrl.trim());
  }

  if (Array.isArray(body.roleUpdates)) {
    const db = getDb();
    for (const upd of body.roleUpdates) {
      if (!["ED1", "ED2", "ED3"].includes(upd.code)) continue;
      if (typeof upd.name === "string" && upd.name.trim()) {
        db.prepare("UPDATE roles SET name = ? WHERE code = ?").run(upd.name.trim(), upd.code);
      }
      if (typeof upd.canAssign === "boolean" && upd.code !== "ED2") {
        db.prepare("UPDATE roles SET can_assign = ? WHERE code = ?").run(
          upd.canAssign ? 1 : 0,
          upd.code
        );
      }
      if (typeof upd.newPasscode === "string" && upd.newPasscode.trim().length >= 6) {
        db.prepare("UPDATE roles SET passcode_hash = ? WHERE code = ?").run(
          hashPasscode(upd.newPasscode.trim()),
          upd.code
        );
      }
    }
  }

  addNotification(
    "sync",
    "Tracker settings updated",
    `Saved by ${user.code} (${user.name}).`
  );

  return NextResponse.json({ ok: true, tokenWarning });
}
