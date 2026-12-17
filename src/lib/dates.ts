import { shiftISTDate, toISTDateString } from "./format";
import type { DatePreset } from "./types";

export interface ResolvedDateRange {
  preset: DatePreset;
  from: string;
  to: string;
  label: string;
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatHumanDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${SHORT_MONTHS[m - 1] ?? ""} ${y}`;
}

export function resolveDateRange(
  presetInput?: string | null,
  fromInput?: string | null,
  toInput?: string | null,
  timeZone = "Asia/Kolkata"
): ResolvedDateRange {
  const today = toISTDateString(new Date(), timeZone);
  const validDate = /^\d{4}-\d{2}-\d{2}$/;

  if (
    presetInput === "custom" &&
    fromInput &&
    toInput &&
    validDate.test(fromInput) &&
    validDate.test(toInput)
  ) {
    const [from, to] = fromInput <= toInput ? [fromInput, toInput] : [toInput, fromInput];
    return {
      preset: "custom",
      from,
      to,
      label: `Custom · ${formatHumanDate(from)} – ${formatHumanDate(to)}`,
    };
  }

  const preset: DatePreset =
    presetInput &&
    ["today", "yesterday", "7d", "30d", "this_month", "last_month", "lifetime"].includes(
      presetInput
    )
      ? (presetInput as DatePreset)
      : "this_month";

  if (preset === "today") {
    return { preset, from: today, to: today, label: `Today · ${formatHumanDate(today)}` };
  }

  if (preset === "yesterday") {
    const y = shiftISTDate(-1, timeZone);
    return { preset, from: y, to: y, label: `Yesterday · ${formatHumanDate(y)}` };
  }

  if (preset === "7d") {
    const from = shiftISTDate(-6, timeZone);
    return {
      preset,
      from,
      to: today,
      label: `Last 7 days · ${formatHumanDate(from)} – ${formatHumanDate(today)}`,
    };
  }

  if (preset === "30d") {
    const from = shiftISTDate(-29, timeZone);
    return {
      preset,
      from,
      to: today,
      label: `Last 30 days · ${formatHumanDate(from)} – ${formatHumanDate(today)}`,
    };
  }

  if (preset === "last_month") {
    const [year, month] = today.split("-").map(Number);
    const prevMonthYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const lastDay = new Date(Date.UTC(prevMonthYear, prevMonth, 0)).getUTCDate();
    const mm = String(prevMonth).padStart(2, "0");
    const from = `${prevMonthYear}-${mm}-01`;
    const to = `${prevMonthYear}-${mm}-${String(lastDay).padStart(2, "0")}`;
    return {
      preset,
      from,
      to,
      label: `Last month · ${SHORT_MONTHS[prevMonth - 1]} ${prevMonthYear}`,
    };
  }

  if (preset === "lifetime") {
    return {
      preset,
      from: "2020-01-01",
      to: today,
      label: "Lifetime · All recorded days",
    };
  }

  const [year, month] = today.split("-");
  const from = `${year}-${month}-01`;
  return {
    preset: "this_month",
    from,
    to: today,
    label: `This month · ${Number(from.slice(8))}–${formatHumanDate(today)}`,
  };
}
