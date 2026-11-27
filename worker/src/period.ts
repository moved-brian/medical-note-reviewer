/**
 * 預算週期：每月 resetDay 日 00:00（tzOffsetHours 時區）重置。
 * 對齊 Anthropic 每月發放促銷額度的日期（使用者帳號為每月 26 日）。
 */

export interface Period {
  /** 週期識別鍵，例如 "2026-11-26"（週期起始日的當地日期） */
  key: string;
  /** 週期起始（UTC ISO 字串） */
  start: string;
  /** 下次重置時間（UTC ISO 字串） */
  end: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function clampDay(year: number, monthIndex: number, day: number): number {
  // monthIndex 為 0–11；Date.UTC(y, m+1, 0) 取得該月最後一天
  const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return Math.min(Math.max(1, day), last);
}

/** 以「當地日期 (y, m, d) 00:00」建立對應的 UTC 時間 */
function localMidnightUtc(year: number, monthIndex: number, day: number, tzOffsetHours: number): Date {
  return new Date(Date.UTC(year, monthIndex, clampDay(year, monthIndex, day)) - tzOffsetHours * 3600 * 1000);
}

export function currentPeriod(now: Date, resetDay: number, tzOffsetHours: number): Period {
  const day = Number.isFinite(resetDay) ? Math.min(31, Math.max(1, Math.floor(resetDay))) : 1;
  const tz = Number.isFinite(tzOffsetHours) ? tzOffsetHours : 0;

  // 轉成當地時間後取年月日
  const local = new Date(now.getTime() + tz * 3600 * 1000);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();

  let start: Date;
  let end: Date;
  if (d >= clampDay(y, m, day)) {
    start = localMidnightUtc(y, m, day, tz);
    end = localMidnightUtc(y, m + 1, day, tz);
  } else {
    start = localMidnightUtc(y, m - 1, day, tz);
    end = localMidnightUtc(y, m, day, tz);
  }

  const startLocal = new Date(start.getTime() + tz * 3600 * 1000);
  const key = `${startLocal.getUTCFullYear()}-${String(startLocal.getUTCMonth() + 1).padStart(2, "0")}-${String(
    startLocal.getUTCDate(),
  ).padStart(2, "0")}`;

  return { key, start: start.toISOString(), end: end.toISOString() };
}

/** 距下次重置的天數（無條件進位），給錯誤訊息用 */
export function daysUntil(iso: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / DAY_MS));
}
