const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const GIB = 1024 ** 3;
const TIB = 1024 ** 4;
const TRAILING_ZERO = /\.0$/;

export const NO_DATA = "没有数据";

/** 「3 秒前」「5 分钟前」这样的相对时间；没有时间时是 — */
export function relativeTime(
  value: string | null | undefined,
  now: number = Date.now()
): string {
  if (!value) {
    return "—";
  }
  const elapsed = Math.max(0, now - new Date(value).getTime());
  if (elapsed < MINUTE) {
    return `${Math.floor(elapsed / SECOND)} 秒前`;
  }
  if (elapsed < HOUR) {
    return `${Math.floor(elapsed / MINUTE)} 分钟前`;
  }
  if (elapsed < DAY) {
    return `${Math.floor(elapsed / HOUR)} 小时前`;
  }
  return `${Math.floor(elapsed / DAY)} 天前`;
}

/** 从某个时间到现在过了多久：「13 分钟」「2 小时 5 分钟」「3 天」 */
export function elapsedSince(
  value: string | null | undefined,
  now: number = Date.now()
): string {
  if (!value) {
    return "—";
  }
  const elapsed = Math.max(0, now - new Date(value).getTime());
  if (elapsed < MINUTE) {
    return "不到 1 分钟";
  }
  if (elapsed < HOUR) {
    return `${Math.floor(elapsed / MINUTE)} 分钟`;
  }
  if (elapsed < DAY) {
    const minutes = Math.floor((elapsed % HOUR) / MINUTE);
    const hours = `${Math.floor(elapsed / HOUR)} 小时`;
    return minutes > 0 ? `${hours} ${minutes} 分钟` : hours;
  }
  return `${Math.floor(elapsed / DAY)} 天`;
}

/** 完整的日期时间，如 2026/12/4 09:31:25 */
export function dateTime(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleString("zh-CN") : "—";
}

/** 使用率，0–100 的整数；容量不是正数时没有数据 */
export function usagePercent(used: number, capacity: number): number | null {
  if (!(capacity > 0 && Number.isFinite(used))) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round((used / capacity) * 100)));
}

/** 一位小数，整数不带 .0 */
function trim(value: number): string {
  return value.toFixed(1).replace(TRAILING_ZERO, "");
}

/** 「44.2 / 96 核」；没有容量时返回 null */
export function cpuAmount(used: number, capacity: number): string | null {
  if (!(capacity > 0)) {
    return null;
  }
  return `${used.toFixed(1)} / ${trim(capacity)} 核`;
}

/** 「223 / 384 GiB」「0.7 / 2 TiB」：单位按容量取；没有容量时返回 null */
export function bytesAmount(used: number, capacity: number): string | null {
  if (!(capacity > 0)) {
    return null;
  }
  const [scale, unit] = capacity >= TIB ? [TIB, "TiB"] : [GIB, "GiB"];
  return `${trim(used / scale)} / ${trim(capacity / scale)} ${unit}`;
}

/** 用量后面带上百分比：「44.2 / 96 核（46%）」 */
export function withPercent(
  amount: string | null,
  percent: number | null
): string {
  if (amount === null || percent === null) {
    return NO_DATA;
  }
  return `${amount}（${percent}%）`;
}
