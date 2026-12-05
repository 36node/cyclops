"use client";

import { useSyncExternalStore } from "react";

import { formatTime } from "@/features/apps/status";
import { dateTime } from "./format";

const FORMATS = {
  /** 今天 09:18 / 昨天 21:55 / 12/3 21:55 */
  short: formatTime,
  /** 2026/12/4 09:31:25 */
  full: dateTime,
} as const;

function subscribe() {
  return () => {
    // 没有要取消的订阅：只用来区分服务端渲染和浏览器
  };
}

type LocalTimeProps = {
  value: string | null | undefined;
  format?: keyof typeof FORMATS;
};

/**
 * 按浏览器的时区显示一个时间。服务端的时区和看页面的人不一定一样，
 * 所以服务端先不出文字，到浏览器里再格式化。
 */
export function LocalTime({ value, format = "short" }: LocalTimeProps) {
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
  if (!value) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <time dateTime={value}>{inBrowser ? FORMATS[format](value) : ""}</time>
  );
}
