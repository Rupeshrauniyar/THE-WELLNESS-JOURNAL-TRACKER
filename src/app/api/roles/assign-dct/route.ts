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
      { ok: false, error: "Your role does not have permission to assign roles." },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    dctId?: string;
    roleCode?: RoleCode | null | "";
  } | null;

  const dctId = body?.dctId?.trim();
  if (!dctId) {
    return NextResponse.json({ ok: false, error: "Missing dctId." }, { status: 400 });
  }

  const requestedRole = body?.roleCode ? String(body.roleCode).trim().toUpperCase() : null;
  if (requestedRole !== null && !VALID_ROLES.has(requestedRole as RoleCode)) {
    return NextResponse.json(
      { ok: false, error: "Invalid role. Allowed: ED1, ED2, ED3, or Unassigned." },
      { status: 400 }
    );
  }

  const db = getDb();
  const folder = db
    .prepare("SELECT id, name, dct_code FROM dct_folders WHERE id = ?")
    .get(dctId) as { id: string; name: string; dct_code: string } | undefined;

  if (!folder) {
    return NextResponse.json({ ok: false, error: "DCT folder not found." }, { status: 404 });
  }

  const roleRow = requestedRole
    ? (db.prepare("SELECT code, name FROM roles WHERE code = ?").get(requestedRole) as
        | { code: RoleCode; name: string }
        | undefined)
    : null;

  db.prepare(
    `UPDATE dct_folders
     SET assigned_role = ?,
         assignment_source = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(roleRow ? roleRow.code : null, roleRow ? "manual" : null, new Date().toISOString(), dctId);

  const label = roleRow ? `${roleRow.code} · ${roleRow.name}` : "Unassigned";
  addNotification(
    "role",
    `${folder.dct_code} (${folder.name}) assigned to ${label}`,
    `Updated by ${user.code} (${user.name})`
  );

  return NextResponse.json({
    ok: true,
    assignedRole: roleRow ? roleRow.code : null,
  });
}
