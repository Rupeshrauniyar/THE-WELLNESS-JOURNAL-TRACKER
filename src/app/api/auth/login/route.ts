import { NextResponse } from "next/server";
import { authenticateByPasscode, createSessionCookieValue } from "@/lib/auth";
import { ensureBackgroundScheduler } from "@/lib/meta-sync";

export async function POST(request: Request) {
  try {
    ensureBackgroundScheduler();
    const body = (await request.json().catch(() => null)) as { passcode?: string } | null;
    const passcode = body?.passcode?.trim() ?? "";

    if (!passcode) {
      return NextResponse.json(
        { ok: false, error: "Please enter your passcode." },
        { status: 400 }
      );
    }

    const role = authenticateByPasscode(passcode);
    if (!role) {
      return NextResponse.json(
        { ok: false, error: "Invalid passcode. Check with Rupesh and try again." },
        { status: 401 }
      );
    }

    const cookie = createSessionCookieValue(role.code);
    const proto =
      request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      new URL(request.url).protocol.replace(":", "");
    const response = NextResponse.json({ ok: true, user: role });
    response.cookies.set(cookie.name, cookie.value, {
      httpOnly: true,
      sameSite: "lax",
      secure: proto === "https",
      path: "/",
      maxAge: cookie.maxAge,
    });
    return response;
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Login failed" },
      { status: 500 }
    );
  }
}
