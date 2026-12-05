import { cn } from "@repo/ui";
import type { ReactNode } from "react";

export type TagTone = "ok" | "bad" | "warn" | "neutral";

const TONES: Record<TagTone, string> = {
  ok: "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300",
  bad: "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300",
  warn: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  neutral:
    "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
};

type TagProps = {
  tone?: TagTone;
  /** 等宽字体，用于集群名、命名空间这类标识 */
  mono?: boolean;
  className?: string;
  children: ReactNode;
};

/** 设计稿里的小标签：6px 圆角、浅底深字。状态、集群名都用它，不用胶囊形的 Badge */
export function Tag({
  tone = "neutral",
  mono = false,
  className,
  children,
}: TagProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-2 text-xs leading-5",
        TONES[tone],
        mono && "font-mono",
        className
      )}
    >
      {children}
    </span>
  );
}
