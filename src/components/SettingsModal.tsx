"use client";

import React, { useEffect, useState } from "react";
import { Check, KeyRound, RefreshCw, Server, ShieldCheck, X } from "lucide-react";
import type { RoleCode, RoleRecord } from "@/lib/types";

interface SettingsModalProps {
  open: boolean;
  canConfigure: boolean;
  onClose: () => void;
  onSavedAndSynced: () => Promise<void>;
}

interface SettingsApiResponse {
  ok: boolean;
  settings?: {
    hasMetaToken: boolean;
    tokenSource: "env" | "database" | "none";
    tokenHealth?: {
      isValid: boolean;
      type: "SYSTEM_USER" | "USER" | "APP" | "UNKNOWN";
      neverExpires: boolean;
      expiresAt: number | null;
      blocked?: boolean;
      errorSubcode?: number | null;
      error?: string;
    } | null;
    metaTokenMasked: string;
    metaAdAccounts: string[];
    driveFolderId: string;
    syncIntervalMinutes: number;
    includeGst: boolean;
    gstPercent: number;
    autoAssignFromName: boolean;
    siteUrl: string;
    roles: RoleRecord[];
  };
  error?: string;
}

export function SettingsModal({
  open,
  canConfigure,
  onClose,
  onSavedAndSynced,
}: SettingsModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"meta" | "roles" | "webhook">("meta");
  const [metaTokenInput, setMetaTokenInput] = useState("");
  const [hasMetaToken, setHasMetaToken] = useState(false);
  const [tokenSource, setTokenSource] = useState<"env" | "database" | "none">("none");
  const [tokenHealth, setTokenHealth] = useState<{
    isValid: boolean;
    type: string;
    neverExpires: boolean;
    blocked?: boolean;
    error?: string;
  } | null>(null);
  const [adAccountsText, setAdAccountsText] = useState(
    "act_1465805651569000, act_1048790464207342"
  );
  const [driveFolderId, setDriveFolderId] = useState(
    "1Fd-c21h8CES0mZFWIFIApxXmDrXlVM9Q"
  );
  const [syncInterval, setSyncInterval] = useState(15);
  const [includeGst, setIncludeGst] = useState(false);
  const [gstPercent, setGstPercent] = useState(18);
  const [autoAssign, setAutoAssign] = useState(true);
  const [rolesDraft, setRolesDraft] = useState<
    Array<{ code: RoleCode; name: string; canAssign: boolean; newPasscode: string }>
  >([]);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setLoading(true);
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => r.json() as Promise<SettingsApiResponse>)
      .then((res) => {
        if (!res.ok || !res.settings) return;
        setHasMetaToken(res.settings.hasMetaToken);
        setTokenSource(res.settings.tokenSource);
        setTokenHealth(res.settings.tokenHealth ?? null);
        setMetaTokenInput(res.settings.hasMetaToken ? res.settings.metaTokenMasked : "");
        setAdAccountsText(res.settings.metaAdAccounts.join(", "));
        setDriveFolderId(res.settings.driveFolderId || "1Fd-c21h8CES0mZFWIFIApxXmDrXlVM9Q");
        setSyncInterval(res.settings.syncIntervalMinutes);
        setIncludeGst(res.settings.includeGst);
        setGstPercent(res.settings.gstPercent);
        setAutoAssign(res.settings.autoAssignFromName);
        setRolesDraft(
          res.settings.roles.map((r) => ({
            code: r.code,
            name: r.name,
            canAssign: r.canAssign,
            newPasscode: "",
          }))
        );
      })
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  async function handleSave(triggerSync: boolean) {
    setSaving(true);
    setFeedback(null);
    try {
      const saveRes = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metaAccessToken: metaTokenInput,
          metaAdAccounts: adAccountsText,
          driveFolderId,
          syncIntervalMinutes: Number(syncInterval),
          includeGst,
          gstPercent: Number(gstPercent),
          autoAssignFromName: autoAssign,
          roleUpdates: rolesDraft.map((r) => ({
            code: r.code,
            name: r.name,
            canAssign: r.canAssign,
            newPasscode: r.newPasscode.trim() ? r.newPasscode.trim() : undefined,
          })),
        }),
      });
      const saveJson = (await saveRes.json()) as { ok?: boolean; error?: string };
      if (!saveRes.ok || !saveJson.ok) {
        setFeedback({ type: "err", text: saveJson.error || "Could not save settings." });
        setSaving(false);
        return;
      }

      if (triggerSync) {
        const syncRes = await fetch("/api/sync", { method: "POST" });
        const syncJson = (await syncRes.json()) as {
          ok?: boolean;
          driveOk?: boolean;
          foldersSynced?: number;
          adsSynced?: number;
          error?: string;
        };
        await onSavedAndSynced();
        if (!syncJson.ok) {
          setFeedback({
            type: syncJson.driveOk ? "ok" : "err",
            text: `Drive synced ${syncJson.foldersSynced ?? 0} DCT folder(s). Meta: ${
              syncJson.error || "token missing"
            }`,
          });
        } else {
          setFeedback({
            type: "ok",
            text: `Synced ${syncJson.foldersSynced ?? 0} Drive DCTs & ${
              syncJson.adsSynced ?? 0
            } Meta ads cleanly.`,
          });
        }
      } else {
        await onSavedAndSynced();
        setFeedback({ type: "ok", text: "Settings saved." });
      }
    } catch {
      setFeedback({ type: "err", text: "Network error saving settings." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="card-glass relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6">
        <div className="flex items-start justify-between gap-4 border-b border-violet-500/15 pb-4">
          <div>
            <h2 className="text-lg font-bold text-white">Connections &amp; Team Roles</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Configure continuous Meta Marketing API sync, GST display, and ED1/ED2/ED3 passcodes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            aria-label="Close settings"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("meta")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "meta"
                ? "bg-violet-600 text-white"
                : "bg-white/5 text-slate-300 hover:bg-white/10"
            }`}
          >
            <Server className="h-3.5 w-3.5" /> Meta API Sync
          </button>
          <button
            type="button"
            onClick={() => setTab("roles")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "roles"
                ? "bg-violet-600 text-white"
                : "bg-white/5 text-slate-300 hover:bg-white/10"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" /> Editors &amp; Passcodes
          </button>
          <button
            type="button"
            onClick={() => setTab("webhook")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "webhook"
                ? "bg-violet-600 text-white"
                : "bg-white/5 text-slate-300 hover:bg-white/10"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" /> Store Webhook
          </button>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-400">Loading configuration...</div>
        ) : (
          <div className="mt-5 space-y-4">
            {!canConfigure && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                Signed in as Editor. Only Lead Editor / Admin (`ED2 · Rupesh`) can save changes.
              </div>
            )}

            {tab === "meta" && (
              <>
                <div>
                  <label className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-300">
                    <span>
                      Meta System User Access Token{" "}
                      <span className="font-normal text-slate-400">
                        (
                        {tokenSource === "env"
                          ? "Loaded from server .env default"
                          : hasMetaToken
                          ? "Saved in database"
                          : "Required once in .env or here"}
                        )
                      </span>
                    </span>
                    {tokenHealth && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          tokenHealth.neverExpires
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {tokenHealth.neverExpires
                          ? "Never expires · System User"
                          : tokenHealth.blocked || /api access blocked/i.test(tokenHealth.error || "")
                          ? "Blocked by Meta (Checkpoint 5258005)"
                          : tokenHealth.isValid
                          ? "Expiring token"
                          : "Expired / Invalid"}
                      </span>
                    )}
                  </label>
                  {(tokenHealth?.blocked || /api access blocked/i.test(tokenHealth?.error || "")) && (
                    <p className="mb-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] leading-relaxed text-rose-200">
                      Your permanent System User token did <strong>not</strong> expire — Meta placed a
                      developer security checkpoint (<span className="font-mono">subcode 5258005</span>) on the
                      owning Facebook/Meta profile. Log into{" "}
                      <span className="underline">facebook.com</span> &amp;{" "}
                      <span className="underline">developers.facebook.com</span> to clear the confirmation prompt;
                      sync will resume automatically without changing tokens.
                    </p>
                  )}
                  <input
                    type="password"
                    value={metaTokenInput}
                    disabled={!canConfigure}
                    onChange={(e) => setMetaTokenInput(e.target.value)}
                    placeholder="EAABsbCS... (System User Token with ads_read & read_insights)"
                    className="w-full rounded-xl border border-violet-500/20 bg-[#0b0815] px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Google Drive DCT Folder URL or ID (Default connected)
                  </label>
                  <input
                    type="text"
                    value={driveFolderId}
                    disabled={!canConfigure}
                    onChange={(e) => setDriveFolderId(e.target.value)}
                    placeholder="1Fd-c21h8CES0mZFWIFIApxXmDrXlVM9Q"
                    className="w-full rounded-xl border border-violet-500/20 bg-[#0b0815] px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Meta Ad Account IDs (comma separated, or add <code className="text-violet-300">auto</code> to discover all)
                  </label>
                  <input
                    type="text"
                    value={adAccountsText}
                    disabled={!canConfigure}
                    onChange={(e) => setAdAccountsText(e.target.value)}
                    placeholder="act_1465805651569000, act_1048790464207342"
                    className="w-full rounded-xl border border-violet-500/20 bg-[#0b0815] px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                      Sync Interval (mins)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={syncInterval}
                      disabled={!canConfigure}
                      onChange={(e) => setSyncInterval(Number(e.target.value))}
                      className="w-full rounded-xl border border-violet-500/20 bg-[#0b0815] px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                      Spend Mode
                    </label>
                    <button
                      type="button"
                      disabled={!canConfigure}
                      onClick={() => setIncludeGst((p) => !p)}
                      className="flex w-full items-center justify-between rounded-xl border border-violet-500/20 bg-[#0b0815] px-3 py-2 text-xs font-medium text-white disabled:opacity-60"
                    >
                      <span>{includeGst ? `Incl. ${gstPercent}% GST` : "Ex-GST (Meta Raw)"}</span>
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          includeGst ? "bg-violet-400" : "bg-slate-500"
                        }`}
                      />
                    </button>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                      Auto-Tag ED1/2/3
                    </label>
                    <button
                      type="button"
                      disabled={!canConfigure}
                      onClick={() => setAutoAssign((p) => !p)}
                      className="flex w-full items-center justify-between rounded-xl border border-violet-500/20 bg-[#0b0815] px-3 py-2 text-xs font-medium text-white disabled:opacity-60"
                    >
                      <span>{autoAssign ? "Enabled" : "Manual Only"}</span>
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          autoAssign ? "bg-emerald-400" : "bg-slate-500"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === "roles" && (
              <div className="space-y-3">
                {rolesDraft.map((role, idx) => (
                  <div
                    key={role.code}
                    className="grid grid-cols-1 gap-3 rounded-xl border border-violet-500/15 bg-[#0c0918] p-3.5 sm:grid-cols-12 sm:items-center"
                  >
                    <div className="sm:col-span-2">
                      <span className="inline-flex rounded-lg bg-violet-500/20 px-2.5 py-1 text-xs font-bold text-violet-200">
                        {role.code}
                      </span>
                    </div>
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                        Editor Name
                      </label>
                      <input
                        type="text"
                        disabled={!canConfigure}
                        value={role.name}
                        onChange={(e) => {
                          const next = [...rolesDraft];
                          next[idx] = { ...role, name: e.target.value };
                          setRolesDraft(next);
                        }}
                        className="w-full rounded-lg border border-violet-500/20 bg-[#140f24] px-2.5 py-1.5 text-xs text-white focus:border-violet-400 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                        New Passcode (optional)
                      </label>
                      <input
                        type="text"
                        disabled={!canConfigure}
                        value={role.newPasscode}
                        placeholder="Leave blank to keep"
                        onChange={(e) => {
                          const next = [...rolesDraft];
                          next[idx] = { ...role, newPasscode: e.target.value };
                          setRolesDraft(next);
                        }}
                        className="w-full rounded-lg border border-violet-500/20 bg-[#140f24] px-2.5 py-1.5 font-mono text-xs text-white placeholder:text-slate-600 focus:border-violet-400 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                        Assign Ads
                      </label>
                      <button
                        type="button"
                        disabled={!canConfigure || role.code === "ED2"}
                        onClick={() => {
                          const next = [...rolesDraft];
                          next[idx] = { ...role, canAssign: !role.canAssign };
                          setRolesDraft(next);
                        }}
                        className={`w-full rounded-lg px-2 py-1.5 text-xs font-semibold ${
                          role.canAssign
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-white/5 text-slate-400"
                        } disabled:opacity-60`}
                      >
                        {role.canAssign ? "Allowed" : "View only"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === "webhook" && (
              <div className="space-y-3 rounded-xl border border-violet-500/15 bg-[#0c0918] p-4 text-xs text-slate-300">
                <p className="font-semibold text-white">
                  Shopify / Razorpay Live Order &amp; Visit Webhook
                </p>
                <p className="text-slate-400">
                  In addition to automatic Meta Graph API sync, your storefront (
                  <code className="text-violet-300">thewellnessjournal.shop</code>) can post verified
                  purchases directly to this tracker:
                </p>
                <pre className="overflow-x-auto rounded-lg bg-black/50 p-3 font-mono text-[11px] text-violet-200">
{`POST /api/webhooks/order
Headers: { "Content-Type": "application/json", "x-webhook-secret": "<WEBHOOK_SECRET>" }
Body: {
  "eventType": "order",
  "orderId": "pay_Rzp12345",
  "utmContent": "DCT#01-ED2",
  "amount": 484
}`}
                </pre>
              </div>
            )}

            {feedback && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  feedback.type === "ok"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                }`}
              >
                {feedback.text}
              </div>
            )}

            {canConfigure && tab !== "webhook" && (
              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-violet-500/15 pt-4">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(false)}
                  className="flex items-center gap-1.5 rounded-xl border border-violet-500/25 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" /> Save Settings
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(true)}
                  className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-violet-600/25 transition hover:from-violet-500 hover:to-purple-500 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${saving ? "animate-spin" : ""}`} />
                  Save &amp; Sync Meta Now
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
