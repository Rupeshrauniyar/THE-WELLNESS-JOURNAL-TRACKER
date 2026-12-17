import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { addNotification, getDb } from "@/lib/db";
import type { RoleCode } from "@/lib/types";

const VALID_ROLES = new Set<RoleCode>(["ED1", "ED2", "ED3"]);

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!user.canAssign) {
    return NextResponse.json(
      { ok: false, error: "Your role does not have permission to assign ads." },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    adId?: string;
    adIds?: string[];
    roleCode?: RoleCode | null | "";
  } | null;

  const targetIds = Array.isArray(body?.adIds)
    ? body.adIds.map((s) => String(s).trim()).filter(Boolean)
    : body?.adId
    ? [String(body.adId).trim()]
    : [];

  if (targetIds.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Select at least one ad to assign." },
      { status: 400 }
    );
  }

  const requestedRole = body?.roleCode ? String(body.roleCode).trim().toUpperCase() : null;
  if (requestedRole !== null && !VALID_ROLES.has(requestedRole as RoleCode)) {
    return NextResponse.json(
      { ok: false, error: "Invalid editor role. Allowed: ED1, ED2, ED3, or Unassigned." },
      { status: 400 }
    );
  }

  const db = getDb();
  const now = new Date().toISOString();
  const roleRow = requestedRole
    ? (db.prepare("SELECT code, name FROM roles WHERE code = ?").get(requestedRole) as
        | { code: RoleCode; name: string }
        | undefined)
    : null;

  const stmt = db.prepare(`
    UPDATE ads
    SET assigned_role = ?,
        assignment_source = ?,
        updated_at = ?
    WHERE id = ?
  `);

  let updated = 0;
  db.exec("BEGIN");
  try {
    for (const id of targetIds) {
      const result = stmt.run(
        roleRow ? roleRow.code : null,
        roleRow ? "manual" : null,
        now,
        id
      );
      updated += Number(result.changes);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Role assignment failed" },
      { status: 500 }
    );
  }

  const label = roleRow ? `${roleRow.code} · ${roleRow.name}` : "Unassigned";
  if (updated === 1) {
    const adRow = db
      .prepare("SELECT name FROM ads WHERE id = ?")
      .get(targetIds[0]) as { name: string } | undefined;
    addNotification(
      "role",
      `${adRow?.name ?? targetIds[0]} assigned to ${label}`,
      `Updated by ${user.code} (${user.name})`
    );
  } else if (updated > 1) {
    addNotification(
      "role",
      `${updated} ads assigned to ${label}`,
      `Bulk updated by ${user.code} (${user.name})`
    );
  }

  return NextResponse.json({
    ok: true,
    updated,
    assignedRole: roleRow ? roleRow.code : null,
  });
}
