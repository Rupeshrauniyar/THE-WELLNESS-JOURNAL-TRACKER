"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Sparkles } from "lucide-react";

export function LoginCard() {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!passcode.trim()) {
      setError("Please enter your passcode.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || "Invalid passcode.");
        setLoading(false);
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Network error while verifying passcode.");
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-600/20 blur-[110px]"
      />

      <div className="card-glass relative w-full max-w-[400px] rounded-2xl p-7 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-700 text-lg font-extrabold text-white shadow-lg shadow-violet-600/35">
            W
          </div>
          <div>
            <div className="text-[15px] font-bold tracking-tight text-white">
              Wellness Journal
            </div>
            <div className="text-xs font-medium text-violet-300/75">
              Meta Ad Tracker
            </div>
          </div>
        </div>

        <h1 className="text-2xl font-extrabold tracking-tight text-white">
          Track every ad live
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
          Ad status, spend, orders, visits, ROAS &amp; ED1 / ED2 / ED3 role attribution.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="passcode-input"
              className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300"
            >
              Your passcode
            </label>
            <div className="relative flex items-center rounded-xl border border-violet-500/25 bg-[#0c0917] transition focus-within:border-violet-400 focus-within:ring-2 focus-within:ring-violet-500/25">
              <Lock className="ml-3.5 h-4 w-4 shrink-0 text-violet-400/70" />
              <input
                id="passcode-input"
                type={showPasscode ? "text" : "password"}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter role passcode"
                autoComplete="current-password"
                className="w-full bg-transparent px-3 py-3 text-sm font-medium text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((prev) => !prev)}
                className="mr-2 flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                {showPasscode ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" /> Hide
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" /> Show
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-violet-600/30 transition hover:from-violet-500 hover:to-purple-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? "Checking..." : "Enter tracker"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          ED1 Amar · ED2 Rupesh · ED3 Krishna
        </p>
      </div>
    </div>
  );
}
