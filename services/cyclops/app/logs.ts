import { listLabelValues, listSeries, queryRange } from "@repo/loki";

import {
  AppMonitoringError,
  type AppMonitoringTarget,
  assertTarget,
} from "./target";

/**
 * 一个应用的历史日志，来自 Loki（各集群的 Pod 日志由 agent 附带的 Alloy 采集、经网关写入，
 * 见 docs/architecture/deploy/observability.md）。
 *
 * 和监控一样按「集群 + namespace + Pod 名前缀」限定。Loki 里的流只有 cluster、namespace、
 * pod、container、node 这几个标签，没有工作负载的标签，所以「服务」也是按 Pod 名前缀认的。
 */

export type AppLogsRange = "1h" | "6h" | "24h" | "7d" | "30d";

export type AppLogLine = {
  /** 纳秒时间戳。超出 Number 的精度，一直按字符串处理 */
  tsNs: string;
  pod: string;
  container: string;
  text: string;
};

/**
 * 翻页的位置：上一页最早那一行的时间，以及这个时间上已经给过几行。
 * 同一纳秒可以有多行，只记时间会漏掉或者重复。
 */
export type AppLogsCursor = { tsNs: string; seen: number };

/**
 * 没查到日志时的原因：
 * - empty：采集是通的，这个范围里确实没有
 * - cluster-not-collected：这个集群近期没有任何日志进来
 * - namespace-not-collected：集群有日志，但没有这个 namespace 的（不在采集范围内）
 */
export type AppLogsCoverage =
  | "ok"
  | "empty"
  | "cluster-not-collected"
  | "namespace-not-collected";

export type AppLogsPage = {
  /** 最新的在前 */
  lines: AppLogLine[];
  /** 还有更早的日志时，取下一页用的位置 */
  next: AppLogsCursor | null;
  coverage: AppLogsCoverage;
};

export type AppLogsQuery = {
  range: AppLogsRange;
  /** 工作负载名。和 instance 都不填时是整个应用 */
  service?: string;
  /** Pod 名，优先于 service */
  instance?: string;
  /** 这个应用现有的全部工作负载名：按前缀认服务时，用来排除名字更长的兄弟 */
  workloads?: string[];
  /** 只要包含这段文字的行，不区分大小写 */
  keyword?: string;
  cursor?: AppLogsCursor;
};

const HOUR_MS = 60 * 60 * 1000;
const RANGE_MS: Record<AppLogsRange, number> = {
  "1h": HOUR_MS,
  "6h": 6 * HOUR_MS,
  "24h": 24 * HOUR_MS,
  "7d": 7 * 24 * HOUR_MS,
  "30d": 30 * 24 * HOUR_MS,
};
/** Loki 单次查询默认最多 5000 行，这里留足余量 */
const PAGE_SIZE = 500;
const MAX_KEYWORD_LENGTH = 200;
/**
 * 判断集群和 namespace 有没有在采集时，总是往回看能选的最长范围：
 * 一个 namespace 安静了几天不等于没有采集（卸载了的应用就是这样）。
 */
const PROBE_MS = RANGE_MS["30d"];
/** 同一纳秒上已经给过的行数的上限：加上一页的行数不能超过 Loki 单次 5000 行的限制 */
const MAX_SEEN = 4000;

// 集群 id 是登记时填的，Pod 和工作负载名来自集群；都只允许名字里会出现的字符
const CLUSTER_ID_PATTERN = /^[A-Za-z0-9]([A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$/;
const RESOURCE_NAME_PATTERN =
  /^[A-Za-z0-9]([A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$/;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const STRING_SPECIAL = /[\\"]/g;
const NS_PATTERN = /^\d{1,20}$/;
const TRAILING_NEWLINE = /\r?\n$/;

/** 正则里的字面量 */
function escapeRegex(value: string): string {
  return value.replace(REGEX_SPECIAL, "\\$&");
}

/** LogQL 双引号字符串里的内容 */
function quote(value: string): string {
  return `"${value.replace(STRING_SPECIAL, "\\$&")}"`;
}

function assertName(value: string, what: string): void {
  if (!RESOURCE_NAME_PATTERN.test(value)) {
    throw new AppMonitoringError(`${what}不合法`);
  }
}

function clusterMatcher(clusterId: string): string {
  if (!CLUSTER_ID_PATTERN.test(clusterId)) {
    throw new AppMonitoringError("集群 id 不合法");
  }
  // 总是带上集群条件：这个 Loki 里还有不带 cluster 标签的其他日志
  return `cluster=${quote(clusterId)}`;
}

/** 限定到应用、服务或实例的流选择器 */
export function buildAppLogSelector(
  target: AppMonitoringTarget,
  query: Pick<AppLogsQuery, "service" | "instance" | "workloads"> = {}
): string {
  assertTarget(target);
  const base = `${clusterMatcher(target.clusterId)},namespace=${quote(target.namespace)}`;

  if (query.instance) {
    assertName(query.instance, "实例名");
    // 实例也必须是这个应用的，不能借这个参数读同一个 namespace 里别的应用
    if (!query.instance.startsWith(`${target.release}-`)) {
      throw new AppMonitoringError("实例不属于这个应用");
    }
    return `{${base},pod=${quote(query.instance)}}`;
  }

  if (query.service) {
    assertName(query.service, "服务名");
    if (
      query.service !== target.release &&
      !query.service.startsWith(`${target.release}-`)
    ) {
      throw new AppMonitoringError("服务不属于这个应用");
    }
    const prefix = `${query.service}-`;
    // web 和 web-worker 两个服务：看 web 时要把 web-worker-* 排除掉
    const siblings = (query.workloads ?? []).filter(
      (name) => name.startsWith(prefix) && RESOURCE_NAME_PATTERN.test(name)
    );
    const excluded = siblings
      .map((name) => `,pod!~${quote(`${escapeRegex(name)}-.*`)}`)
      .join("");
    return `{${base},pod=~${quote(`${escapeRegex(query.service)}-.*`)}${excluded}}`;
  }

  return `{${base},pod=~${quote(`${escapeRegex(target.release)}-.*`)}}`;
}

/** 完整的 LogQL：流选择器加关键字过滤 */
export function buildAppLogQuery(
  target: AppMonitoringTarget,
  query: Pick<AppLogsQuery, "service" | "instance" | "workloads" | "keyword">
): string {
  const selector = buildAppLogSelector(target, query);
  const keyword = query.keyword?.trim() ?? "";
  if (!keyword) {
    return selector;
  }
  if (keyword.length > MAX_KEYWORD_LENGTH) {
    throw new AppMonitoringError("关键字太长");
  }
  return `${selector} |~ ${quote(`(?i)${escapeRegex(keyword)}`)}`;
}

function windowOf(range: AppLogsRange, now: Date) {
  // 调用方传进来的值不一定在类型里（server action 的入参来自浏览器）
  if (!Object.hasOwn(RANGE_MS, range)) {
    throw new AppMonitoringError("时间范围不合法");
  }
  const endMs = now.getTime();
  return {
    startNs: `${endMs - RANGE_MS[range]}000000`,
    endNs: `${endMs}000000`,
  };
}

function assertCursor(cursor: AppLogsCursor): void {
  if (
    !(
      NS_PATTERN.test(cursor.tsNs) &&
      Number.isInteger(cursor.seen) &&
      cursor.seen >= 0 &&
      cursor.seen <= MAX_SEEN
    )
  ) {
    throw new AppMonitoringError("翻页位置不合法");
  }
}

/** 这一页最早的那个时间上有几行；和上一页是同一个时间时接着往上数 */
function nextCursor(
  lines: AppLogLine[],
  previous: AppLogsCursor | undefined
): AppLogsCursor | null {
  const oldest = lines.at(-1);
  if (!oldest) {
    return null;
  }
  const sameTime = lines.filter((line) => line.tsNs === oldest.tsNs).length;
  const carried = previous?.tsNs === oldest.tsNs ? previous.seen : 0;
  return { tsNs: oldest.tsNs, seen: sameTime + carried };
}

async function probeCoverage(
  target: AppMonitoringTarget,
  now: Date
): Promise<AppLogsCoverage> {
  const endMs = now.getTime();
  const namespaces = await listLabelValues("namespace", {
    query: `{${clusterMatcher(target.clusterId)}}`,
    startNs: `${endMs - PROBE_MS}000000`,
    endNs: `${endMs}000000`,
  });
  if (namespaces.length === 0) {
    return "cluster-not-collected";
  }
  return namespaces.includes(target.namespace)
    ? "empty"
    : "namespace-not-collected";
}

/** 取一页历史日志，最新的在前 */
export async function getAppLogs(
  target: AppMonitoringTarget,
  query: AppLogsQuery,
  now: Date = new Date()
): Promise<AppLogsPage> {
  const logql = buildAppLogQuery(target, query);
  const { startNs, endNs } = windowOf(query.range, now);
  const { cursor } = query;
  if (cursor) {
    assertCursor(cursor);
  }

  // Loki 的 end 不包含在内：从游标的下一纳秒开始往回取，再丢掉这个时间上已经给过的行
  const entries = await queryRange({
    query: logql,
    startNs,
    endNs: cursor ? (BigInt(cursor.tsNs) + 1n).toString() : endNs,
    limit: PAGE_SIZE + (cursor?.seen ?? 0),
    direction: "backward",
  });

  // queryRange 按时间从早到晚排好了
  let lines: AppLogLine[] = entries.reverse().map((entry) => ({
    tsNs: entry.tsNs,
    pod: entry.stream?.pod ?? "",
    container: entry.stream?.container ?? "",
    text: entry.line.replace(TRAILING_NEWLINE, ""),
  }));
  const full = entries.length >= PAGE_SIZE + (cursor?.seen ?? 0);
  if (cursor) {
    let skipped = 0;
    lines = lines.filter((line) => {
      if (line.tsNs === cursor.tsNs && skipped < cursor.seen) {
        skipped += 1;
        return false;
      }
      return true;
    });
  }

  if (lines.length === 0 && !cursor) {
    return {
      lines,
      next: null,
      coverage: await probeCoverage(target, now),
    };
  }
  return {
    lines,
    next: full ? nextCursor(lines, cursor) : null,
    coverage: "ok",
  };
}

/** 这段时间里有日志的 Pod 名，包括已经不存在的（旧版本的、跑完的 Job） */
export async function listAppLogPods(
  target: AppMonitoringTarget,
  range: AppLogsRange,
  now: Date = new Date()
): Promise<string[]> {
  const series = await listSeries({
    match: buildAppLogSelector(target),
    ...windowOf(range, now),
  });
  const pods = new Set<string>();
  for (const labels of series) {
    if (labels.pod) {
      pods.add(labels.pod);
    }
  }
  return [...pods].sort();
}
