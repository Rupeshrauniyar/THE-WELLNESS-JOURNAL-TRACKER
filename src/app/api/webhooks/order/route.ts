import { NextResponse } from "next/server";
import { addNotification, getDb } from "@/lib/db";

export async function POST(request: Request) {
  const expectedSecret = process.env.WEBHOOK_SECRET?.trim();
  const providedSecret = request.headers.get("x-webhook-secret")?.trim();

  if (expectedSecret && expectedSecret !== "twj-webhook-secret-change-me" && providedSecret !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as {
    eventType?: "order" | "visit";
    orderId?: string;
    adId?: string;
    utmContent?: string;
    amount?: number;
    customerEmail?: string;
  } | null;

  if (!body || !["order", "visit"].includes(body.eventType || "")) {
    return NextResponse.json({ ok: false, error: "Invalid eventType" }, { status: 400 });
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO store_events (event_type, order_id, ad_id, utm_content, amount, customer_email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    body.eventType!,
    body.orderId ?? null,
    body.adId ?? null,
    body.utmContent ?? null,
    Number(body.amount || 0) || 0,
    body.customerEmail ?? null,
    now
  );

  if (body.eventType === "order") {
    addNotification(
      "order",
      `New order ₹${Math.round(Number(body.amount || 0))} recorded`,
      body.utmContent ? `Attributed tag: ${body.utmContent}` : "Store webhook received"
    );
  }

  return NextResponse.json({ ok: true });
}
