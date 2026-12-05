/**
 * agent 给的日志行是文本：`[实例名] 2026-12-04T09:31:02.123456789Z 内容`
 * （只看一个实例时没有前面的实例名）。这里拆成时间、实例、内容三段，拆不开的整行当内容。
 */

export type LogLine = {
  /** 本地时间 `2026-12-04 09:31:02`；行里没有时间戳时为 null */
  time: string | null;
  instance: string | null;
  text: string;
  level: "warn" | "error" | null;
};

const LINE =
  /^(?:\[([^\]]+)\] )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2}) ?(.*)$/;
const WARN = /\bWARN(ING)?\b/i;
const ERROR = /\b(ERROR|FATAL|PANIC)\b/i;
const INSTANCE_ONLY = /^\[([^\]]+)\] (.*)$/;

const pad = (value: number) => String(value).padStart(2, "0");

function localTime(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  return `${day} ${clock}`;
}

function levelOf(text: string): LogLine["level"] {
  if (ERROR.test(text)) {
    return "error";
  }
  return WARN.test(text) ? "warn" : null;
}

/** 历史日志（Loki）的一行：时间和实例是单独的字段，不用从文本里拆 */
export function entryToLogLine(entry: {
  tsNs: string;
  pod: string;
  text: string;
}): LogLine {
  // 纳秒时间戳超出 Number 的精度，先去掉后六位变成毫秒
  const ms = Number(entry.tsNs.slice(0, -6));
  return {
    time: Number.isFinite(ms) ? localTime(new Date(ms).toISOString()) : null,
    instance: entry.pod || null,
    text: entry.text,
    level: levelOf(entry.text),
  };
}

/** fallbackInstance：只看一个实例时行里不带实例名，用选中的那个 */
export function parseLogLine(
  line: string,
  fallbackInstance: string | null = null
): LogLine {
  const match = LINE.exec(line);
  if (match) {
    const [, instance, stamp, , zone, text = ""] = match;
    return {
      time: localTime(`${stamp}${zone}`),
      instance: instance ?? fallbackInstance,
      text,
      level: levelOf(text),
    };
  }
  // 读取失败这类没有时间戳的行
  const plain = INSTANCE_ONLY.exec(line);
  if (plain) {
    return {
      time: null,
      instance: plain[1] ?? fallbackInstance,
      text: plain[2] ?? "",
      level: levelOf(plain[2] ?? ""),
    };
  }
  return {
    time: null,
    instance: fallbackInstance,
    text: line,
    level: levelOf(line),
  };
}
