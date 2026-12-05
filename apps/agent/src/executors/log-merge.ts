/**
 * 把几个实例各自的日志合成一份：按每行开头的时间戳从早到晚排，只留最后 tail 行。
 * `kubectl logs --timestamps` 的每一行以 RFC3339 时间开头，小数位数不固定、时区可以是 Z 或偏移，
 * 所以不能直接比字符串。
 */

const STAMP =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})(?: |$)/;
const NANO_DIGITS = 9;

export type InstanceLines = { name: string; lines: string[] };

/** 一行的时间，纳秒；认不出时间戳时返回 null */
export function timestampNs(line: string): bigint | null {
  const match = STAMP.exec(line);
  if (!match) {
    return null;
  }
  const [, seconds = "", fraction = "", zone = "Z"] = match;
  const ms = Date.parse(`${seconds}${zone}`);
  if (Number.isNaN(ms)) {
    return null;
  }
  return (
    BigInt(ms) * 1_000_000n + BigInt(fraction.padEnd(NANO_DIGITS, "0") || "0")
  );
}

export function mergeByTime(sources: InstanceLines[], tail: number): string[] {
  const rows: { at: bigint; order: number; text: string }[] = [];
  let order = 0;
  for (const source of sources) {
    // 没有时间戳的行（多行输出的后半截）跟着同一个实例的上一行
    let last = 0n;
    for (const line of source.lines) {
      last = timestampNs(line) ?? last;
      rows.push({ at: last, order, text: `[${source.name}] ${line}` });
      order += 1;
    }
  }
  rows.sort((left, right) => {
    if (left.at !== right.at) {
      return left.at < right.at ? -1 : 1;
    }
    return left.order - right.order;
  });
  return rows.slice(-tail).map((row) => row.text);
}
