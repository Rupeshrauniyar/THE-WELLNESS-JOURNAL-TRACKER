"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  CheckCircle2,
  ExternalLink,
  FileText,
  Film,
  Filter,
  FolderOpen,
  LogOut,
  RefreshCw,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";
import {
  formatCount,
  formatCtr,
  formatINR,
  formatINRCompact,
  formatPercent,
  formatRelativeTime,
  formatRoas,
} from "@/lib/format";
import type {
  AdRow,
  DashboardPayload,
  DatePreset,
  DctBatchRow,
  DisplayStatus,
  RoleCode,
  RoleRecord,
} from "@/lib/types";
import { SettingsModal } from "./SettingsModal";

type SortColumn =
  | "name"
  | "spend"
  | "orders"
  | "visits"
  | "cac"
  | "roas"
  | "hookRate"
  | "holdRate"
  | "ctr";

const DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "lifetime", label: "Lifetime" },
];

function StatusPill({ status }: { status: DisplayStatus }) {
  if (status === "Live") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
        Live
      </span>
    );
  }
  if (status === "Paused") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
        Paused
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-600/40 bg-slate-800/60 px-2.5 py-0.5 text-[11px] font-semibold text-slate-400">
      <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
      Off
    </span>
  );
}

function TopRankBadge({ rank }: { rank: number }) {
  if (rank === 0) {
    return (
      <div className="flex flex-col items-center gap-1">
        <span className="text-2xl leading-none" aria-hidden>
          🏆
        </span>
        <span className="text-[11px] font-extrabold tracking-widest text-amber-400">1ST</span>
      </div>
    );
  }
  if (rank === 1) {
    return (
      <div className="flex flex-col items-center gap-1">
        <span className="text-2xl leading-none" aria-hidden>
          😇
        </span>
        <span className="text-[11px] font-extrabold tracking-widest text-violet-300">2ND</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-2xl leading-none" aria-hidden>
        🔥
      </span>
      <span className="text-[11px] font-extrabold tracking-widest text-orange-400">3RD</span>
    </div>
  );
}

function RoleSelectControl({
  adId,
  value,
  roles,
  disabled,
  busy,
  onAssign,
}: {
  adId: string;
  value: RoleCode | null;
  roles: RoleRecord[];
  disabled: boolean;
  busy: boolean;
  onAssign: (adId: string, roleCode: RoleCode | null) => Promise<void>;
}) {
  return (
    <select
      aria-label="Assign editor role"
      disabled={disabled || busy}
      value={value ?? ""}
      onChange={(e) => {
        const next = (e.target.value || null) as RoleCode | null;
        void onAssign(adId, next);
      }}
      className={`whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1 text-xs font-semibold transition focus:border-violet-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
        value
          ? "border-violet-500/35 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25"
          : "border-slate-700/80 bg-[#0d0a18] text-slate-400 hover:border-violet-500/30"
      }`}
    >
      <option value="" className="bg-[#120e22] text-slate-300">
        Unassigned
      </option>
      {roles.map((role) => (
        <option key={role.code} value={role.code} className="bg-[#120e22] text-white">
          {role.code} {role.name}
        </option>
      ))}
    </select>
  );
}

export function DashboardClient({ initialData }: { initialData: DashboardPayload }) {
  const router = useRouter();
  const [data, setData] = useState<DashboardPayload>(initialData);
  const [preset, setPreset] = useState<DatePreset>(initialData.dateRange.preset);
  const [fromDate, setFromDate] = useState<string>(initialData.dateRange.from);
  const [toDate, setToDate] = useState<string>(initialData.dateRange.to);

  const [searchQuery, setSearchQuery] = useState("");
  const [editorFilter, setEditorFilter] = useState<string>("all"); // "all" | "ED1" | "ED2" | "ED3" | "unassigned"
  const [statusFilter, setStatusFilter] = useState<string>("all"); // "all" | "Live" | "Paused" | "Off"
  const [liveOnly, setLiveOnly] = useState(false);

  const [sortColumn, setSortColumn] = useState<SortColumn>("spend");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [visibleLimit, setVisibleLimit] = useState(50);

  const [selectedAdIds, setSelectedAdIds] = useState<string[]>([]);
  const [assigningAdId, setAssigningAdId] = useState<string | null>(null);
  const [assigningDctId, setAssigningDctId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadingRange, setLoadingRange] = useState(false);

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((type: "ok" | "err", text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(id);
  }, [toast]);

  // Close notification popover on outside click
  useEffect(() => {
    if (!notificationsOpen) return;
    function onClickOutside(event: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [notificationsOpen]);

  const fetchDashboard = useCallback(
    async (nextPreset: DatePreset, nextFrom?: string, nextTo?: string) => {
      setLoadingRange(true);
      try {
        const params = new URLSearchParams();
        params.set("preset", nextPreset);
        if (nextPreset === "custom" && nextFrom && nextTo) {
          params.set("from", nextFrom);
          params.set("to", nextTo);
        }
        const res = await fetch(`/api/dashboard?${params.toString()}`, { cache: "no-store" });
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        const json = (await res.json()) as { ok: boolean; data?: DashboardPayload };
        if (json.ok && json.data) {
          setData(json.data);
          setFromDate(json.data.dateRange.from);
          setToDate(json.data.dateRange.to);
        }
      } finally {
        setLoadingRange(false);
      }
    },
    [router]
  );

  // Silent continuous UI auto-refresh every 60 seconds so background Meta sync updates stay live
  useEffect(() => {
    const timer = setInterval(() => {
      void fetchDashboard(preset, fromDate, toDate);
    }, 60 * 1000);
    return () => clearInterval(timer);
  }, [fetchDashboard, preset, fromDate, toDate]);

  async function handlePresetChange(next: DatePreset) {
    setPreset(next);
    setVisibleLimit(50);
    await fetchDashboard(next);
  }

  async function handleCustomDateApply(nextFrom: string, nextTo: string) {
    setFromDate(nextFrom);
    setToDate(nextTo);
    if (nextFrom && nextTo) {
      setPreset("custom");
      setVisibleLimit(50);
      await fetchDashboard("custom", nextFrom, nextTo);
    }
  }

  async function handleManualSync() {
    setSyncing(true);
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const json = (await res.json()) as {
        ok: boolean;
        driveOk?: boolean;
        foldersSynced?: number;
        adsSynced?: number;
        error?: string;
      };
      await fetchDashboard(preset, fromDate, toDate);
      if (json.ok) {
        showToast(
          "ok",
          `Synced ${json.foldersSynced ?? 0} Drive DCTs & ${json.adsSynced ?? 0} Meta ads.`
        );
      } else if (json.driveOk) {
        showToast(
          "ok",
          `Synced ${json.foldersSynced ?? 0} Drive DCT folders. (${json.error || "Meta token needed"})`
        );
      } else {
        showToast("err", json.error || "Sync returned an error.");
      }
    } catch {
      showToast("err", "Failed to trigger live sync.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleAssignDct(dctId: string, roleCode: RoleCode | null) {
    setAssigningDctId(dctId);
    try {
      const res = await fetch("/api/roles/assign-dct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dctId, roleCode }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        showToast("err", json.error || "Could not assign DCT role.");
        return;
      }
      await fetchDashboard(preset, fromDate, toDate);
      const roleLabel =
        data.roles.find((r) => r.code === roleCode)?.name ?? "Unassigned";
      showToast(
        "ok",
        roleCode ? `Assigned DCT to ${roleCode} · ${roleLabel}` : "Cleared DCT role."
      );
    } catch {
      showToast("err", "Network error updating DCT role.");
    } finally {
      setAssigningDctId(null);
    }
  }

  async function handleAssignSingle(adId: string, roleCode: RoleCode | null) {
    setAssigningAdId(adId);
    try {
      const res = await fetch("/api/roles/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adId, roleCode }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        showToast("err", json.error || "Could not assign role.");
        return;
      }
      await fetchDashboard(preset, fromDate, toDate);
      const roleLabel =
        data.roles.find((r) => r.code === roleCode)?.name ?? "Unassigned";
      showToast(
        "ok",
        roleCode ? `Assigned ad to ${roleCode} · ${roleLabel}` : "Cleared ad editor role."
      );
    } catch {
      showToast("err", "Network error updating role.");
    } finally {
      setAssigningAdId(null);
    }
  }

  async function handleBulkAssign(roleCode: RoleCode | null) {
    if (selectedAdIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/roles/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adIds: selectedAdIds, roleCode }),
      });
      const json = (await res.json()) as { ok?: boolean; updated?: number; error?: string };
      if (!res.ok || !json.ok) {
        showToast("err", json.error || "Bulk assignment failed.");
        return;
      }
      setSelectedAdIds([]);
      await fetchDashboard(preset, fromDate, toDate);
      showToast(
        "ok",
        roleCode
          ? `Assigned ${json.updated ?? selectedAdIds.length} ads to ${roleCode}.`
          : `Unassigned ${json.updated ?? selectedAdIds.length} ads.`
      );
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleOpenNotifications() {
    const next = !notificationsOpen;
    setNotificationsOpen(next);
    if (next && data.notifications.some((n) => !n.isRead)) {
      await fetch("/api/notifications/read", { method: "POST" });
      setData((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => ({ ...n, isRead: true })),
      }));
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const roleMap = useMemo(() => {
    const m = new Map<RoleCode, RoleRecord>();
    for (const r of data.roles) m.set(r.code, r);
    return m;
  }, [data.roles]);

  const filteredAds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.ads.filter((ad) => {
      if (liveOnly && ad.displayStatus !== "Live") return false;
      if (!liveOnly && statusFilter !== "all" && ad.displayStatus !== statusFilter) return false;
      if (editorFilter === "unassigned" && ad.assignedRole !== null) return false;
      if (
        editorFilter !== "all" &&
        editorFilter !== "unassigned" &&
        ad.assignedRole !== editorFilter
      ) {
        return false;
      }
      if (q) {
        const matchName = ad.name.toLowerCase().includes(q);
        const matchCamp = (ad.campaignName || "").toLowerCase().includes(q);
        const matchId = ad.id.toLowerCase().includes(q);
        if (!matchName && !matchCamp && !matchId) return false;
      }
      return true;
    });
  }, [data.ads, editorFilter, liveOnly, searchQuery, statusFilter]);

  const sortedAds = useMemo(() => {
    const list = [...filteredAds];
    const mult = sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      if (sortColumn === "name") {
        return a.name.localeCompare(b.name) * mult;
      }
      const valA = a[sortColumn] ?? -1;
      const valB = b[sortColumn] ?? -1;
      return (Number(valA) - Number(valB)) * mult;
    });
    return list;
  }, [filteredAds, sortColumn, sortDir]);

  const visibleAds = useMemo(
    () => sortedAds.slice(0, visibleLimit),
    [sortedAds, visibleLimit]
  );

  // Filtered summary strip computed over filteredAds so searching/filtering updates totals accurately
  const filteredSummary = useMemo(() => {
    let spend = 0;
    let orders = 0;
    let visits = 0;
    let revenue = 0;
    let impressions = 0;
    let clicks = 0;
    for (const ad of filteredAds) {
      spend += ad.spend;
      orders += ad.orders;
      visits += ad.visits;
      revenue += ad.revenue;
      impressions += ad.impressions;
      clicks += ad.clicks;
    }
    const cac = orders > 0 ? spend / orders : null;
    const roas = spend > 0 ? revenue / spend : 0;
    const ctr = impressions > 0 ? (clicks / impressions) * 100 : null;
    const hookPool = filteredAds.filter((a) => a.hookRate !== null);
    const holdPool = filteredAds.filter((a) => a.holdRate !== null);
    const hookRate =
      hookPool.length > 0
        ? hookPool.reduce((acc, a) => acc + (a.hookRate || 0), 0) / hookPool.length
        : null;
    const holdRate =
      holdPool.length > 0
        ? holdPool.reduce((acc, a) => acc + (a.holdRate || 0), 0) / holdPool.length
        : null;

    return { spend, orders, visits, revenue, cac, roas, ctr, hookRate, holdRate };
  }, [filteredAds]);

  const unreadCount = data.notifications.filter((n) => !n.isRead).length;

  function toggleSort(col: SortColumn) {
    if (sortColumn === col) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortColumn(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  }

  function renderSortHeader(col: SortColumn, label: string, alignRight = true) {
    const active = sortColumn === col;
    return (
      <button
        type="button"
        onClick={() => toggleSort(col)}
        className={`inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider transition ${
          active ? "text-violet-300" : "text-slate-400 hover:text-slate-200"
        } ${alignRight ? "justify-end" : "justify-start"}`}
      >
        {label}
        {active &&
          (sortDir === "desc" ? (
            <ArrowDown className="h-3 w-3" />
          ) : (
            <ArrowUp className="h-3 w-3" />
          ))}
      </button>
    );
  }

  function toggleSelectAd(id: string) {
    setSelectedAdIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAllVisible() {
    const visibleIds = visibleAds.map((a) => a.id);
    const allSelected = visibleIds.every((id) => selectedAdIds.includes(id));
    if (allSelected) {
      setSelectedAdIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedAdIds(Array.from(new Set([...selectedAdIds, ...visibleIds])));
    }
  }

  return (
    <div className="min-h-screen pb-16">
      {/* Sticky Topbar */}
      <header className="sticky top-0 z-40 border-b border-violet-500/15 bg-[#090711]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-700 text-base font-extrabold text-white shadow-md shadow-violet-600/35">
              W
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-white sm:text-[15px]">
                  Wellness Journal
                </span>
                <span className="text-xs font-medium text-violet-300/80 sm:text-sm">
                  Ad Tracker
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    data.sync.mode === "connected" || data.sync.driveConnected
                      ? "animate-pulse bg-emerald-400"
                      : data.sync.mode === "error"
                      ? "bg-rose-400"
                      : "bg-amber-400"
                  }`}
                />
                <span>
                  Drive {data.sync.driveConnected ? `synced (${data.dctBatches.length})` : "pending"}
                  {" · "}
                  {data.sync.mode === "connected"
                    ? `Meta ${
                        data.sync.lastSyncAt ? formatRelativeTime(data.sync.lastSyncAt) : "ready"
                      }`
                    : data.sync.mode === "error"
                    ? "Meta error"
                    : "Meta token needed"}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleManualSync()}
              className="flex items-center gap-1.5 rounded-xl border border-violet-500/25 bg-[#161128] px-3 py-1.5 text-xs font-semibold text-violet-200 transition hover:border-violet-400/50 hover:bg-violet-500/15 disabled:opacity-50"
              title="Sync Google Drive DCT folder and Meta Graph API"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">{syncing ? "Syncing..." : "Sync Now"}</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-violet-500/20 bg-[#140f24] px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-violet-400/40 hover:text-white"
              title="Meta API Connection & Role Settings"
            >
              <Settings className="h-3.5 w-3.5 text-violet-300" />
              <span className="hidden md:inline">Connections</span>
            </button>

            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => void handleOpenNotifications()}
                className="relative flex h-8.5 w-8.5 items-center justify-center rounded-xl border border-violet-500/20 bg-[#140f24] text-slate-300 transition hover:border-violet-400/40 hover:text-white"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-500 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="card-glass absolute right-0 mt-2 w-[310px] rounded-2xl p-3 sm:w-[360px]">
                  <div className="mb-2 flex items-center justify-between border-b border-violet-500/15 pb-2">
                    <span className="text-xs font-bold text-white">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotificationsOpen(false)}
                      className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                    {data.notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        No recent alerts yet.
                      </p>
                    ) : (
                      data.notifications.map((n) => (
                        <div
                          key={n.id}
                          className="rounded-xl border border-violet-500/15 bg-[#0e0a1a] px-3 py-2"
                        >
                          <div className="text-xs font-semibold text-white">{n.title}</div>
                          {n.detail && (
                            <div className="mt-0.5 text-[11px] text-slate-400">{n.detail}</div>
                          )}
                          <div className="mt-1 text-[10px] text-slate-500">
                            {formatRelativeTime(n.createdAt)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 rounded-full border border-violet-500/25 bg-[#151026] py-1 pl-1.5 pr-3">
              <div
                className="flex h-6.5 w-6.5 items-center justify-center rounded-full text-xs font-bold text-white"
                style={{ backgroundColor: data.user.avatarColor }}
              >
                {data.user.name.charAt(0).toUpperCase()}
              </div>
              <div className="leading-tight">
                <div className="text-xs font-bold text-white">{data.user.name}</div>
                <div className="text-[10px] font-medium text-violet-300/80">
                  {data.user.code} · {data.user.title}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex items-center gap-1 rounded-xl border border-violet-500/20 bg-[#140f24] px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-rose-500/40 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="mx-auto max-w-6xl space-y-8 px-4 pt-6 sm:px-6">
        {(data.sync.mode !== "connected" || data.sync.lastSyncStatus === "error") && (
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 sm:flex-row sm:items-center">
            <div className="text-xs leading-relaxed text-amber-100">
              {data.sync.mode === "missing_token" ? (
                <>
                  <span className="font-bold text-amber-300">
                    Default Meta API Token Not Set:
                  </span>{" "}
                  Add <code className="font-mono text-amber-200">META_ACCESS_TOKEN</code> to{" "}
                  <code className="font-mono text-amber-200">ad-tracker/.env</code> (loaded
                  automatically on startup) or save it once in{" "}
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="font-bold underline decoration-amber-400 underline-offset-2 hover:text-white"
                  >
                    Connections
                  </button>{" "}
                  to pull 100% live dynamic Meta ads.
                </>
              ) : (
                <>
                  <span className="font-bold text-rose-300">Meta Sync Notice:</span>{" "}
                  {/api access blocked/i.test(data.sync.lastSyncError || "")
                    ? "Meta API access is blocked by a Developer Account Security Checkpoint (Error 5258005 — your System User token did NOT expire). Open facebook.com & developers.facebook.com on your primary profile to clear the confirmation prompt, then click Sync Now."
                    : data.sync.lastSyncError || "Waiting for Meta Graph API response."}
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="shrink-0 rounded-xl bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
            >
              Configure Meta API
            </button>
          </div>
        )}

        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-2xl ${
              toast.type === "ok"
                ? "border-emerald-500/40 bg-[#0d1f19] text-emerald-200"
                : "border-rose-500/40 bg-[#230e18] text-rose-200"
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{toast.text}</span>
          </div>
        )}

        {/* Section 1: Overview Strip + Top Ads */}
        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-white">Top ads</h1>
              <p className="mt-0.5 text-xs text-slate-400">
                Biggest spenders at ROAS 1.5 or better across your Meta ad accounts.
              </p>
            </div>
            <div className="rounded-full border border-violet-500/25 bg-[#151026] px-3.5 py-1 text-xs font-semibold text-violet-200">
              {data.dateRange.label}
            </div>
          </div>

          <div className="space-y-3">
            {data.topAds.length === 0 ? (
              <div className="card-glass rounded-2xl p-6 text-center text-sm text-slate-400">
                No ads with recorded spend in this date range yet.
              </div>
            ) : (
              data.topAds.map((ad, index) => {
                const role = ad.assignedRole ? roleMap.get(ad.assignedRole) : null;
                return (
                  <div
                    key={ad.id}
                    className={`${
                      index === 0 ? "card-gold" : "card-glass"
                    } rounded-2xl px-4 py-4 transition hover:border-violet-400/40 sm:px-5`}
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-4">
                        <div className="w-10 shrink-0 pt-0.5 text-center">
                          <TopRankBadge rank={index} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-bold text-white sm:text-[15px]">
                              {ad.name}
                            </span>
                            <StatusPill status={ad.displayStatus} />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span>
                              Role{" "}
                              <strong className="font-semibold text-violet-200">
                                {role ? `${role.code} ${role.name}` : "Unassigned"}
                              </strong>
                            </span>
                            <span className="text-slate-600">·</span>
                            <span>{ad.creativeType}</span>
                            {ad.campaignName && (
                              <>
                                <span className="text-slate-600">·</span>
                                <span className="truncate max-w-[260px]">{ad.campaignName}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-4 border-t border-violet-500/15 pt-3 sm:flex sm:items-center sm:gap-7 sm:border-t-0 sm:pt-0">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Spend
                          </div>
                          <div className="tabular-nums mt-0.5 text-base font-extrabold text-white sm:text-lg">
                            {formatINR(ad.spend)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Orders · Visits
                          </div>
                          <div className="tabular-nums mt-0.5 text-sm font-bold text-slate-100 sm:text-base">
                            {formatCount(ad.orders)}{" "}
                            <span className="text-xs font-normal text-slate-400">
                              · {formatCount(ad.visits)}
                            </span>
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            CAC
                          </div>
                          <div className="tabular-nums mt-0.5 text-sm font-bold text-white sm:text-base">
                            {formatINR(ad.cac)}
                          </div>
                        </div>
                        <div className="text-left sm:text-right">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            ROAS
                          </div>
                          <div
                            className={`tabular-nums mt-0.5 text-base font-extrabold sm:text-lg ${
                              ad.roas >= 1.5
                                ? "text-emerald-400"
                                : ad.roas >= 1.0
                                ? "text-amber-300"
                                : "text-rose-400"
                            }`}
                          >
                            {formatRoas(ad.roas)}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Section 2: Team Performance (ED1 Amar, ED2 Rupesh, ED3 Krishna) */}
        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-white">
                Who&apos;s winning
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Ranked by winning spend (ROAS ≥ 1.5). Tap an editor to filter All ads below.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Users className="h-3.5 w-3.5 text-violet-400" />
              <span>ED1 Amar · ED2 Rupesh · ED3 Krishna</span>
            </div>
          </div>

          <div className="card-glass overflow-hidden rounded-2xl p-3 sm:p-4">
            <div className="mb-2 px-2 text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Editors
            </div>
            <div className="space-y-2.5">
              {data.teamPerformance.map((member, index) => {
                const isSelected = editorFilter === member.code;
                const isSelf = data.user.code === member.code;
                const winSharePct =
                  member.totalSpend > 0
                    ? Math.min(100, Math.round((member.winningSpend / member.totalSpend) * 100))
                    : 0;

                return (
                  <button
                    key={member.code}
                    type="button"
                    onClick={() =>
                      setEditorFilter((prev) => (prev === member.code ? "all" : member.code))
                    }
                    className={`w-full rounded-xl border p-3.5 text-left transition ${
                      isSelected
                        ? "border-violet-400/60 bg-violet-500/15"
                        : "border-violet-500/15 bg-[#0e0b1a]/80 hover:border-violet-500/35 hover:bg-[#151029]"
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="tabular-nums w-4 text-center text-xs font-bold text-slate-400">
                          {index + 1}
                        </span>
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-inner"
                          style={{ backgroundColor: member.avatarColor }}
                        >
                          {member.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-white">{member.name}</span>
                            <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                              {member.code}
                            </span>
                            {isSelf && (
                              <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                You
                              </span>
                            )}
                            {isSelected && (
                              <span className="rounded-full border border-violet-400/40 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                                Filtered
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span>
                              {data.dctBatches.filter((d) => d.assignedRole === member.code).length}{" "}
                              DCTs · {member.totalAds} ads ({member.liveAds} live)
                            </span>
                            <span className="text-slate-600">·</span>
                            <span>{formatCount(member.orders)} orders</span>
                            <span className="text-slate-600">·</span>
                            <span>{formatCount(member.visits)} visits</span>
                            <span className="text-slate-600">·</span>
                            <span
                              className={
                                member.roas >= 1.5 ? "font-semibold text-emerald-400" : ""
                              }
                            >
                              ROAS {formatRoas(member.roas)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-row items-baseline justify-between gap-4 pl-7 sm:flex-col sm:items-end sm:pl-0">
                        <div className="tabular-nums text-base font-extrabold text-white">
                          {formatINRCompact(member.winningSpend)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          winning spend of {formatINRCompact(member.totalSpend)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 pl-7">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all"
                          style={{ width: `${winSharePct}%` }}
                        />
                      </div>
                      {member.bestAdName && (
                        <div className="mt-1.5 truncate text-[11px] text-slate-400">
                          Best:{" "}
                          <span className="text-slate-300">{member.bestAdName}</span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Live Google Drive DCT Creative Pipeline */}
        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-white">
                DCT creative pipeline
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Synced live from Google Drive <code className="text-violet-300">Wellness DCT</code>{" "}
                folder &amp; cross-matched with Meta ad status.
              </p>
            </div>
            <a
              href={`https://drive.google.com/drive/folders/${data.sync.driveFolderId}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/25 bg-[#151026] px-3.5 py-1.5 text-xs font-semibold text-violet-200 transition hover:border-violet-400/50 hover:text-white"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Open Drive Folder
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="card-glass overflow-hidden rounded-2xl p-3 sm:p-4">
            {data.sync.lastDriveError && (
              <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                Drive Sync Error: {data.sync.lastDriveError}
              </div>
            )}

            {data.dctBatches.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No DCT folders found yet in Drive folder{" "}
                <code className="text-violet-300">{data.sync.driveFolderId}</code>. Click{" "}
                <strong>Sync Meta</strong> in the topbar to refresh.
              </div>
            ) : (
              <div className="space-y-2.5">
                {data.dctBatches
                  .filter(
                    (batch) =>
                      editorFilter === "all" ||
                      (editorFilter === "unassigned"
                        ? batch.assignedRole === null
                        : batch.assignedRole === editorFilter)
                  )
                  .map((batch: DctBatchRow) => {
                    const statusColors =
                      batch.pipelineStatus === "Live in Meta"
                        ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                        : batch.pipelineStatus === "Video Ready"
                        ? "border-violet-500/35 bg-violet-500/15 text-violet-200"
                        : batch.pipelineStatus === "Paused in Meta"
                        ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                        : batch.pipelineStatus === "Needs Editor"
                        ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                        : "border-sky-500/35 bg-sky-500/15 text-sky-300";

                    return (
                      <div
                        key={batch.id}
                        className="rounded-xl border border-violet-500/15 bg-[#0e0b1a]/85 p-3.5 transition hover:border-violet-500/35"
                      >
                        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-lg bg-violet-600/25 px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide text-violet-200">
                                {batch.dctCode}
                              </span>
                              <a
                                href={batch.driveUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-sm font-bold text-white hover:text-violet-300"
                              >
                                {batch.name}
                                <ExternalLink className="h-3 w-3 text-slate-500" />
                              </a>
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusColors}`}
                              >
                                {batch.pipelineStatus}
                              </span>
                              {batch.strategistTag && (
                                <span className="rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                                  {batch.strategistTag}
                                </span>
                              )}
                            </div>

                            {/* Drive files list (live mp4/scripts/docs inside subfolder) */}
                            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                              {batch.files.length === 0 ? (
                                <span className="text-slate-500">Folder empty</span>
                              ) : (
                                batch.files.map((file) => (
                                  <a
                                    key={file.id}
                                    href={file.href}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/20 bg-[#151026] px-2.5 py-1 text-slate-200 transition hover:border-violet-400/50 hover:text-white"
                                  >
                                    {file.kind === "video" || file.kind === "inspo" ? (
                                      <Film
                                        className={`h-3 w-3 ${
                                          file.kind === "video"
                                            ? "text-emerald-400"
                                            : "text-amber-300"
                                        }`}
                                      />
                                    ) : (
                                      <FileText className="h-3 w-3 text-violet-300" />
                                    )}
                                    <span className="font-medium">{file.title}</span>
                                    <span className="text-[10px] text-slate-500">
                                      {file.modified}
                                    </span>
                                  </a>
                                ))
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-violet-500/15 pt-3 lg:justify-end lg:border-t-0 lg:pt-0">
                            {batch.linkedAdsCount > 0 ? (
                              <div className="flex items-center gap-4 text-xs">
                                <div>
                                  <div className="text-[10px] uppercase text-slate-500">Spend</div>
                                  <div className="tabular-nums font-bold text-white">
                                    {formatINR(batch.spend)}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[10px] uppercase text-slate-500">Orders</div>
                                  <div className="tabular-nums font-bold text-white">
                                    {formatCount(batch.orders)}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[10px] uppercase text-slate-500">Visits</div>
                                  <div className="tabular-nums font-bold text-slate-200">
                                    {formatCount(batch.visits)}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[10px] uppercase text-slate-500">ROAS</div>
                                  <div
                                    className={`tabular-nums font-extrabold ${
                                      batch.roas >= 1.5 ? "text-emerald-400" : "text-amber-300"
                                    }`}
                                  >
                                    {formatRoas(batch.roas)}
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-400">
                                Drive modified{" "}
                                <span className="font-semibold text-slate-200">
                                  {batch.lastModified || "Recently"}
                                </span>
                              </div>
                            )}

                            <RoleSelectControl
                              adId={batch.id}
                              value={batch.assignedRole}
                              roles={data.roles}
                              disabled={!data.user.canAssign}
                              busy={assigningDctId === batch.id}
                              onAssign={handleAssignDct}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </section>

        {/* Section 4: All Ads Table + Filters + Role Assignment */}
        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-white">All ads</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Names as in Meta Ads Manager. Assign{" "}
                <strong className="text-violet-200">ED1 Amar</strong>,{" "}
                <strong className="text-violet-200">ED2 Rupesh</strong>, or{" "}
                <strong className="text-violet-200">ED3 Krishna</strong> directly per ad row.
              </p>
            </div>
            {loadingRange && (
              <span className="text-xs font-medium text-violet-300">Refreshing range...</span>
            )}
          </div>

          {/* Search + Role + Status + Live Only */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
              <div className="relative md:col-span-5">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ads by name or campaign..."
                  className="w-full rounded-xl border border-violet-500/20 bg-[#120e22] py-2.5 pl-10 pr-3 text-xs font-medium text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <select
                  aria-label="Filter by editor role"
                  value={editorFilter}
                  onChange={(e) => setEditorFilter(e.target.value)}
                  className="w-full rounded-xl border border-violet-500/20 bg-[#120e22] px-3 py-2.5 text-xs font-semibold text-white focus:border-violet-400 focus:outline-none"
                >
                  <option value="all">All editors</option>
                  {data.roles.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} · {r.name}
                    </option>
                  ))}
                  <option value="unassigned">Unassigned only</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  aria-label="Filter by status"
                  disabled={liveOnly}
                  value={liveOnly ? "Live" : statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full rounded-xl border border-violet-500/20 bg-[#120e22] px-3 py-2.5 text-xs font-semibold text-white focus:border-violet-400 focus:outline-none disabled:opacity-50"
                >
                  <option value="all">All statuses</option>
                  <option value="Live">Live only</option>
                  <option value="Paused">Paused</option>
                  <option value="Off">Off / Archived</option>
                </select>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-violet-500/20 bg-[#120e22] px-3.5 py-2 md:col-span-2">
                <span className="text-xs font-semibold text-slate-200">Live only</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={liveOnly}
                  onClick={() => setLiveOnly((p) => !p)}
                  className={`relative h-5 w-9 rounded-full transition ${
                    liveOnly ? "bg-violet-600" : "bg-slate-700"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${
                      liveOnly ? "left-4.5" : "left-0.5"
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Date Presets + From/To Pickers */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {DATE_PRESETS.map((item) => {
                  const active = preset === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handlePresetChange(item.id)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? "bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-md shadow-violet-600/25"
                          : "border border-violet-500/20 bg-[#120e22] text-slate-300 hover:border-violet-400/40 hover:text-white"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 rounded-xl border border-violet-500/20 bg-[#120e22] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <span>From</span>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => void handleCustomDateApply(e.target.value, toDate)}
                    className="bg-transparent text-xs font-semibold text-white focus:outline-none"
                  />
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-violet-500/20 bg-[#120e22] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <span>To</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => void handleCustomDateApply(fromDate, e.target.value)}
                    className="bg-transparent text-xs font-semibold text-white focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* Bulk Assign Bar */}
            {selectedAdIds.length > 0 && data.user.canAssign && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/40 bg-violet-600/15 px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-violet-100">
                  <Filter className="h-3.5 w-3.5 text-violet-300" />
                  <span>{selectedAdIds.length} ad(s) selected</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {data.roles.map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void handleBulkAssign(r.code)}
                      className="rounded-lg bg-violet-600 px-3 py-1 text-xs font-bold text-white transition hover:bg-violet-500 disabled:opacity-50"
                    >
                      Assign {r.code} ({r.name})
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void handleBulkAssign(null)}
                    className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/10"
                  >
                    Unassign
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAdIds([])}
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Summary Metrics Bar (matching reference layout) */}
            <div className="card-glass flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl px-4 py-3 text-xs">
              <span className="tabular-nums font-bold text-white">
                {filteredAds.length} <span className="font-normal text-slate-400">ads</span>
              </span>
              <span className="text-slate-600">·</span>
              <span className="tabular-nums text-slate-400">
                Spend{" "}
                <strong className="font-bold text-white">
                  {formatINR(filteredSummary.spend)}
                </strong>
              </span>
              <span className="tabular-nums text-slate-400">
                Orders{" "}
                <strong className="font-bold text-white">
                  {formatCount(filteredSummary.orders)}
                </strong>
              </span>
              <span className="tabular-nums text-slate-400">
                Visits{" "}
                <strong className="font-bold text-white">
                  {formatCount(filteredSummary.visits)}
                </strong>
              </span>
              <span className="tabular-nums text-slate-400">
                CAC{" "}
                <strong className="font-bold text-white">
                  {formatINR(filteredSummary.cac)}
                </strong>
              </span>
              <span className="tabular-nums text-slate-400">
                ROAS{" "}
                <strong
                  className={`font-bold ${
                    filteredSummary.roas >= 1.5 ? "text-emerald-400" : "text-white"
                  }`}
                >
                  {formatRoas(filteredSummary.roas)}
                </strong>
              </span>
              <span className="tabular-nums text-slate-400">
                Hook{" "}
                <strong className="font-bold text-white">
                  {formatPercent(filteredSummary.hookRate)}
                </strong>
              </span>
              <span className="tabular-nums text-slate-400">
                Hold{" "}
                <strong className="font-bold text-white">
                  {formatPercent(filteredSummary.holdRate)}
                </strong>
              </span>
              <span className="tabular-nums text-slate-400">
                CTR{" "}
                <strong className="font-bold text-white">
                  {formatCtr(filteredSummary.ctr)}
                </strong>
              </span>
            </div>

            {/* Desktop Table */}
            <div className="card-glass hidden overflow-x-auto rounded-2xl md:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-violet-500/15 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="w-9 py-3.5 pl-4 pr-2">
                      <input
                        type="checkbox"
                        aria-label="Select all visible ads"
                        checked={
                          visibleAds.length > 0 &&
                          visibleAds.every((a) => selectedAdIds.includes(a.id))
                        }
                        onChange={toggleSelectAllVisible}
                        className="h-3.5 w-3.5 accent-violet-500"
                      />
                    </th>
                    <th className="w-8 px-1.5 py-3.5 text-center">#</th>
                    <th className="px-2.5 py-3.5">{renderSortHeader("name", "AD", false)}</th>
                    <th className="px-2 py-3.5 text-left">ROLE</th>
                    <th className="px-2 py-3.5 text-right">{renderSortHeader("spend", "SPEND")}</th>
                    <th className="px-2 py-3.5 text-right">{renderSortHeader("cac", "CAC")}</th>
                    <th className="px-2 py-3.5 text-right">{renderSortHeader("visits", "VISITS")}</th>
                    <th className="px-2 py-3.5 text-right">{renderSortHeader("roas", "ROAS")}</th>
                    <th className="px-2 py-3.5 text-right">{renderSortHeader("hookRate", "HOOK")}</th>
                    <th className="px-2 py-3.5 text-right">{renderSortHeader("holdRate", "HOLD")}</th>
                    <th className="py-3.5 pl-2 pr-4 text-right">{renderSortHeader("ctr", "CTR")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-violet-500/10 text-xs">
                  {visibleAds.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-12 text-center text-sm text-slate-400">
                        No ads match the current filters.
                      </td>
                    </tr>
                  ) : (
                    visibleAds.map((ad: AdRow, idx: number) => {
                      const isSelfRow = ad.assignedRole === data.user.code;
                      return (
                        <tr
                          key={ad.id}
                          className={`transition hover:bg-violet-500/[0.06] ${
                            isSelfRow ? "border-l-2 border-l-violet-500 bg-violet-500/[0.04]" : ""
                          }`}
                        >
                          <td className="py-3.5 pl-4 pr-2 align-top">
                            <input
                              type="checkbox"
                              aria-label={`Select ${ad.name}`}
                              checked={selectedAdIds.includes(ad.id)}
                              onChange={() => toggleSelectAd(ad.id)}
                              className="mt-1 h-3.5 w-3.5 accent-violet-500"
                            />
                          </td>
                          <td className="tabular-nums px-1.5 py-3.5 text-center align-top font-bold text-slate-400">
                            {idx === 0 ? "🏆" : idx === 1 ? "😇" : idx === 2 ? "🔥" : idx + 1}
                          </td>
                          <td className="max-w-[265px] px-2.5 py-3.5 align-top">
                            <div className="break-words font-semibold leading-snug text-white">
                              {ad.name}
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <StatusPill status={ad.displayStatus} />
                              <span className="rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                                {ad.creativeType}
                              </span>
                              {isSelfRow && (
                                <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  You
                                </span>
                              )}
                              {ad.campaignName && (
                                <span className="truncate max-w-[180px] text-[10px] text-slate-500">
                                  {ad.campaignName}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-3.5 align-top">
                            <RoleSelectControl
                              adId={ad.id}
                              value={ad.assignedRole}
                              roles={data.roles}
                              disabled={!data.user.canAssign}
                              busy={assigningAdId === ad.id}
                              onAssign={handleAssignSingle}
                            />
                          </td>
                          <td className="tabular-nums whitespace-nowrap px-2 py-3.5 text-right align-top font-bold text-white">
                            {formatINR(ad.spend)}
                          </td>
                          <td className="tabular-nums whitespace-nowrap px-2 py-3.5 text-right align-top">
                            <div className="font-bold text-white">{formatINR(ad.cac)}</div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {formatCount(ad.orders)} orders
                            </div>
                          </td>
                          <td className="tabular-nums whitespace-nowrap px-2 py-3.5 text-right align-top font-semibold text-slate-200">
                            {formatCount(ad.visits)}
                          </td>
                          <td
                            className={`tabular-nums whitespace-nowrap px-2 py-3.5 text-right align-top font-extrabold ${
                              ad.roas >= 1.5
                                ? "text-emerald-400"
                                : ad.roas >= 1.0
                                ? "text-amber-300"
                                : "text-rose-400"
                            }`}
                          >
                            {formatRoas(ad.roas)}
                          </td>
                          <td className="tabular-nums whitespace-nowrap px-2 py-3.5 text-right align-top text-slate-200">
                            {formatPercent(ad.hookRate)}
                          </td>
                          <td className="tabular-nums whitespace-nowrap px-2 py-3.5 text-right align-top text-slate-200">
                            {formatPercent(ad.holdRate)}
                          </td>
                          <td className="tabular-nums whitespace-nowrap py-3.5 pl-2 pr-4 text-right align-top text-slate-200">
                            {formatCtr(ad.ctr)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View */}
            <div className="space-y-3 md:hidden">
              {visibleAds.length === 0 ? (
                <div className="card-glass rounded-2xl p-6 text-center text-xs text-slate-400">
                  No ads match the current filters.
                </div>
              ) : (
                visibleAds.map((ad, idx) => (
                  <div key={ad.id} className="card-glass rounded-2xl p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-400">#{idx + 1}</div>
                        <div className="mt-0.5 break-words text-sm font-bold text-white">
                          {ad.name}
                        </div>
                      </div>
                      <StatusPill status={ad.displayStatus} />
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <RoleSelectControl
                        adId={ad.id}
                        value={ad.assignedRole}
                        roles={data.roles}
                        disabled={!data.user.canAssign}
                        busy={assigningAdId === ad.id}
                        onAssign={handleAssignSingle}
                      />
                      <span className="text-[11px] text-slate-400">{ad.creativeType}</span>
                    </div>

                    <div className="mt-3.5 grid grid-cols-4 gap-2 border-t border-violet-500/15 pt-3 text-xs">
                      <div>
                        <div className="text-[10px] uppercase text-slate-500">Spend</div>
                        <div className="tabular-nums font-bold text-white">
                          {formatINR(ad.spend)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-500">Orders</div>
                        <div className="tabular-nums font-bold text-white">
                          {formatCount(ad.orders)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-500">Visits</div>
                        <div className="tabular-nums font-bold text-slate-200">
                          {formatCount(ad.visits)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] uppercase text-slate-500">ROAS</div>
                        <div
                          className={`tabular-nums font-extrabold ${
                            ad.roas >= 1.5 ? "text-emerald-400" : "text-amber-300"
                          }`}
                        >
                          {formatRoas(ad.roas)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {sortedAds.length > visibleAds.length && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 50)}
                  className="rounded-xl border border-violet-500/25 bg-[#120e22] px-5 py-2.5 text-xs font-bold text-white transition hover:border-violet-400/50 hover:bg-violet-500/15"
                >
                  Show 50 more · {visibleAds.length} of {sortedAds.length}
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Meta Formula Footer */}
        <footer className="border-t border-violet-500/15 pt-5 text-xs leading-relaxed text-slate-500">
          <p>
            Numbers come from Meta Marketing API and refresh automatically every{" "}
            {data.sync.intervalMinutes} minutes on the always-on server. Spend is{" "}
            {data.sync.includeGst ? `incl. ${data.sync.gstPercent}% GST` : "ex-GST"}. CAC, Orders,
            Visits, and ROAS use Meta-attributed conversion insights.
          </p>
          <p className="mt-1">
            Hook = 3-second plays ÷ impressions · Hold = ThruPlays ÷ impressions · CTR = link
            clicks ÷ impressions.
          </p>
        </footer>
      </main>

      <SettingsModal
        open={settingsOpen}
        canConfigure={data.user.canConfigure}
        onClose={() => setSettingsOpen(false)}
        onSavedAndSynced={async () => {
          await fetchDashboard(preset, fromDate, toDate);
        }}
      />
    </div>
  );
}
