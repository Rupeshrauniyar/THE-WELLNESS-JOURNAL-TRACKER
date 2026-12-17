import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb, getSetting, setSetting, verifyPasscode } from "./db";
import type { RoleCode, RoleRecord } from "./types";

export const SESSION_COOKIE_NAME = "twj_ad_tracker_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function getSessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;

  // On serverless hosts where /tmp is ephemeral across cold starts, derive a stable secret
  // across lambdas if SESSION_SECRET wasn't explicitly set in Vercel Environment Variables.
  if (process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return crypto
      .createHash("sha256")
      .update(
        `twj:${process.env.VERCEL_PROJECT_ID || "tracker"}:${
          process.env.PASSCODE_ED2 || "rupesh11"
        }:${process.env.META_ACCESS_TOKEN || "default"}`
      )
      .digest("hex");
  }

  let persisted = getSetting("session_secret");
  if (!persisted) {
    persisted = crypto.randomBytes(32).toString("hex");
    setSetting("session_secret", persisted);
  }
  return persisted;
}

interface SessionPayload {
  roleCode: RoleCode;
  exp: number;
}

function signPayload(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionPayload;
    if (!decoded.roleCode || !decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function authenticateByPasscode(passcode: string): RoleRecord | null {
  const clean = passcode.trim();
  if (!clean) return null;

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT code, name, title, passcode_hash, can_assign, can_configure, avatar_color
       FROM roles`
    )
    .all() as Array<{
    code: RoleCode;
    name: string;
    title: string;
    passcode_hash: string;
    can_assign: number;
    can_configure: number;
    avatar_color: string;
  }>;

  for (const row of rows) {
    if (verifyPasscode(clean, row.passcode_hash)) {
      return {
        code: row.code,
        name: row.name,
        title: row.title,
        canAssign: Boolean(row.can_assign),
        canConfigure: Boolean(row.can_configure),
        avatarColor: row.avatar_color,
      };
    }
  }
  return null;
}

export function createSessionCookieValue(roleCode: RoleCode): {
  name: string;
  value: string;
  maxAge: number;
} {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  return {
    name: SESSION_COOKIE_NAME,
    value: signPayload({ roleCode, exp }),
    maxAge: SESSION_TTL_SECONDS,
  };
}

export async function getCurrentUser(): Promise<RoleRecord | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;

  const parsed = verifyToken(raw);
  if (!parsed) return null;

  const db = getDb();
  const row = db
    .prepare(
      `SELECT code, name, title, can_assign, can_configure, avatar_color
       FROM roles
       WHERE code = ?`
    )
    .get(parsed.roleCode) as
    | {
        code: RoleCode;
        name: string;
        title: string;
        can_assign: number;
        can_configure: number;
        avatar_color: string;
      }
    | undefined;

  if (!row) return null;

  return {
    code: row.code,
    name: row.name,
    title: row.title,
    canAssign: Boolean(row.can_assign),
    canConfigure: Boolean(row.can_configure),
    avatarColor: row.avatar_color,
  };
}
