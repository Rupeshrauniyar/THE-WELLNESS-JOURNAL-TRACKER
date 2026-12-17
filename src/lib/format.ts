const inrIntegerFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

const intFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

/** Formats rupee amounts with Indian digit grouping (e.g. ₹22,30,506). */
export function formatINR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }
  const rounded = Math.round(amount);
  return `₹${inrIntegerFormatter.format(rounded)}`;
}

/** Formats rupee amounts compactly using K and L (Lakhs) matching Indian ad dashboards. */
export function formatINRCompact(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }
  if (Math.abs(amount) >= 100000) {
    return `₹${(amount / 100000).toFixed(2)}L`;
  }
  if (Math.abs(amount) >= 1000) {
    return `₹${(amount / 1000).toFixed(1)}K`;
  }
  return `₹${inrIntegerFormatter.format(Math.round(amount))}`;
}

export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "0";
  }
  return intFormatter.format(Math.round(value));
}

export function formatRoas(roas: number | null | undefined): string {
  if (roas === null || roas === undefined || !Number.isFinite(roas)) {
    return "0.00";
  }
  return roas.toFixed(2);
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(1)}%`;
}

export function formatCtr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(2)}%`;
}

/** Returns relative human time such as "Just now", "4 min ago", "2 h ago". */
export function formatRelativeTime(isoString: string | null | undefined): string {
  if (!isoString) return "Never";
  const time = new Date(isoString).getTime();
  if (Number.isNaN(time)) return "Unknown";
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 45) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

/** Returns YYYY-MM-DD in the given IANA timezone (defaults to Asia/Kolkata). */
export function toISTDateString(
  date: Date = new Date(),
  timeZone = "Asia/Kolkata"
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function shiftISTDate(daysDelta: number, timeZone = "Asia/Kolkata"): string {
  const now = new Date();
  const shifted = new Date(now.getTime() + daysDelta * 86400 * 1000);
  return toISTDateString(shifted, timeZone);
}
