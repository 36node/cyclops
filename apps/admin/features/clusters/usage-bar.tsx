import { cn } from "@repo/ui";

type UsageBarProps = {
  /** 这根条说的是什么，给读屏用，如「CPU 使用率」 */
  label: string;
  /** 0–100；null 表示没有数据，只画底色 */
  percent: number | null;
  /** 到这个百分比变成黄色 */
  warnAt?: number;
  className?: string;
};

/** 用量有没有到提醒的程度 */
export function isHighUsage(percent: number | null, warnAt = 90): boolean {
  return percent !== null && percent >= warnAt;
}

/** 设计稿的用量条：6px 高、3px 圆角，蓝色填充，到了 warnAt 变黄 */
export function UsageBar({ label, percent, warnAt, className }: UsageBarProps) {
  const high = warnAt !== undefined && isHighUsage(percent, warnAt);
  return (
    <div
      aria-label={label}
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={percent ?? undefined}
      className={cn(
        "h-1.5 overflow-hidden rounded-[3px] bg-neutral-200 dark:bg-neutral-800",
        className
      )}
      role="progressbar"
    >
      {percent !== null && (
        <div
          className={cn(
            "h-full",
            high ? "bg-amber-600 dark:bg-amber-500" : "bg-blue-600"
          )}
          style={{ width: `${percent}%` }}
        />
      )}
    </div>
  );
}
