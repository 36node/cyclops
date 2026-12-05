"use client";

import type { AppLogLine, AppLogsRange } from "@repo/services/cyclops";
import type { AppDetail } from "@repo/services/deploy";
import { Button, cn, Input } from "@repo/ui";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { appLogPodsAction, appLogsAction } from "@/features/apps/action";
import { entryToLogLine } from "./log-lines";
import {
  ALL_SCOPE,
  parseScope,
  type ScopeGroup,
  ScopeSelect,
  serviceOf,
  serviceScope,
} from "./log-scope";
import {
  ACTION,
  CONTROL,
  FOOTER,
  INSTANCE_COLORS,
  LOG_AREA,
  LOGS_ROOT,
  LogRow,
  LogsMenu,
  type LogsMode,
  SEARCH_BOX,
  shortName,
} from "./log-view";

/** 每个服务最多列几个已经不存在的实例 */
const MAX_GONE = 5;
const RANGES: { value: AppLogsRange; label: string }[] = [
  { value: "1h", label: "最近 1 小时" },
  { value: "6h", label: "最近 6 小时" },
  { value: "24h", label: "最近 24 小时" },
  { value: "7d", label: "最近 7 天" },
  { value: "30d", label: "最近 30 天" },
];

type LogsPage = Extract<
  Awaited<ReturnType<typeof appLogsAction>>,
  { success: true }
>["data"];
type Filter = {
  range: AppLogsRange;
  /** 见 log-scope：整个应用、一个服务或者一个实例 */
  scope: string;
  keyword: string;
};
type LogsState = {
  lines: AppLogLine[];
  next: LogsPage["next"];
  coverage: LogsPage["coverage"] | null;
  error: string | null;
  loading: boolean;
};

const EMPTY: LogsState = {
  lines: [],
  next: null,
  coverage: null,
  error: null,
  loading: true,
};

function request(appId: string, filter: Filter) {
  const { service, instance } = parseScope(filter.scope);
  return {
    id: appId,
    range: filter.range,
    ...(service && { service }),
    ...(instance && { instance }),
    ...(filter.keyword && { keyword: filter.keyword }),
  };
}

/** 条件变了就从头取；loadMore 接着往更早的取 */
function useHistoryLogs(appId: string, filter: Filter) {
  const [state, setState] = useState<LogsState>(EMPTY);
  const { range, scope, keyword } = filter;
  // 每换一次条件加一：还在路上的「加载更早的」回来时发现对不上，就不往上接
  const generation = useRef(0);

  useEffect(() => {
    let stopped = false;
    generation.current += 1;
    setState(EMPTY);
    appLogsAction(request(appId, { range, scope, keyword })).then((result) => {
      if (stopped) {
        return;
      }
      setState(
        result.success
          ? { ...result.data, error: null, loading: false }
          : { ...EMPTY, error: result.error.message, loading: false }
      );
    });
    return () => {
      stopped = true;
    };
  }, [appId, range, scope, keyword]);

  const loadMore = async () => {
    const cursor = state.next;
    if (!cursor || state.loading) {
      return;
    }
    const started = generation.current;
    setState((current) => ({ ...current, loading: true }));
    const result = await appLogsAction({ ...request(appId, filter), cursor });
    if (generation.current !== started) {
      return;
    }
    setState((current) =>
      result.success
        ? {
            ...current,
            lines: [...current.lines, ...result.data.lines],
            next: result.data.next,
            error: null,
            loading: false,
          }
        : { ...current, error: result.error.message, loading: false }
    );
  };

  return { ...state, loadMore };
}

/** 这段时间里有日志的实例。取不到时返回空，下拉里就只有运行中的实例 */
function useLogPods(appId: string, range: AppLogsRange): string[] {
  const [pods, setPods] = useState<string[]>([]);
  useEffect(() => {
    let stopped = false;
    appLogPodsAction({ id: appId, range }).then((result) => {
      if (!stopped) {
        setPods(result.success ? result.data : []);
      }
    });
    return () => {
      stopped = true;
    };
  }, [appId, range]);
  return pods;
}

function Notice({
  title,
  children,
  onRealtime,
}: {
  title: string;
  children: ReactNode;
  onRealtime: () => void;
}) {
  return (
    <div className="mt-3 rounded-[10px] border border-dashed px-6 py-12 text-center">
      <div className="font-medium text-sm">{title}</div>
      <p className="mx-auto mt-1.5 max-w-xl text-muted-foreground text-sm leading-[22px]">
        {children}
      </p>
      <Button
        className={cn(ACTION, "mt-4")}
        onClick={onRealtime}
        variant="outline"
      >
        看实时日志
      </Button>
    </div>
  );
}

type HistoryLogsProps = {
  app: AppDetail;
  /** 从「服务」带过来的服务名；没有时为 null */
  initialService: string | null;
  mode: LogsMode;
  onModeChange: (mode: LogsMode) => void;
};

export function HistoryLogs({
  app,
  initialService,
  mode,
  onModeChange,
}: HistoryLogsProps) {
  const onRealtime = () => onModeChange("realtime");
  const [range, setRange] = useState<AppLogsRange>("24h");
  const [scope, setScope] = useState(
    initialService ? serviceScope(initialService) : ALL_SCOPE
  );
  const [draft, setDraft] = useState("");
  const [keyword, setKeyword] = useState("");
  const { lines, next, coverage, error, loading, loadMore } = useHistoryLogs(
    app.id,
    { range, scope, keyword }
  );
  const pods = useLogPods(app.id, range);

  const services = useMemo(
    () => (app.live?.workloads ?? []).map((item) => item.name),
    [app.live]
  );
  const running = useMemo(
    () =>
      new Set(
        (app.live?.workloads ?? []).flatMap((item) =>
          item.instances.map((pod) => pod.name)
        )
      ),
    [app.live]
  );
  const groups = useMemo(() => {
    const selected = parseScope(scope).instance;
    const byService = new Map<string | null, string[]>(
      services.map((name) => [name, []])
    );
    for (const name of new Set([...running, ...pods])) {
      const owner = serviceOf(name, services);
      byService.set(owner, [...(byService.get(owner) ?? []), name]);
    }
    return [...byService].map(([owner, names]): ScopeGroup => {
      // 没有集群上报的状态时不知道哪些还在，全部照常列出
      const gone = app.live
        ? names.filter((name) => !running.has(name)).sort()
        : [];
      // 定时任务的实例名里带着时间，倒着排最近的在前
      const listed = new Set(gone.reverse().slice(0, MAX_GONE));
      if (selected) {
        listed.add(selected);
      }
      const shown = names
        .filter((name) => !gone.includes(name) || listed.has(name))
        .sort();
      return {
        service: owner,
        instances: shown.map((name) => ({
          name,
          ...(gone.includes(name) && { note: "（已不存在）" }),
        })),
        hidden: names.length - shown.length,
      };
    });
  }, [app.live, running, pods, services, scope]);

  const multiContainer = useMemo(() => {
    const containers = new Map<string, Set<string>>();
    for (const line of lines) {
      const seen = containers.get(line.pod) ?? new Set<string>();
      seen.add(line.container);
      containers.set(line.pod, seen);
    }
    return new Set(
      [...containers].filter(([, seen]) => seen.size > 1).map(([pod]) => pod)
    );
  }, [lines]);
  const colorOf = (pod: string) => {
    const index = services.indexOf(serviceOf(pod, services) ?? "");
    return INSTANCE_COLORS[Math.max(index, 0) % INSTANCE_COLORS.length] ?? "";
  };

  const search = (event: FormEvent) => {
    event.preventDefault();
    setKeyword(draft.trim());
  };
  const download = () => {
    const text = lines
      .map((line) => {
        const parsed = entryToLogLine(line);
        return `${parsed.time ?? ""} ${line.pod}/${line.container} ${line.text}`;
      })
      .join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${app.release}-history.log`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const notCollected =
    coverage === "cluster-not-collected" ||
    coverage === "namespace-not-collected";

  return (
    <div className={LOGS_ROOT}>
      <div className="flex flex-wrap items-center gap-2">
        <ScopeSelect
          groups={groups}
          onChange={setScope}
          release={app.release}
          value={scope}
        />
        <form className={SEARCH_BOX} onSubmit={search}>
          <Input
            aria-label="搜索历史日志"
            className={cn(CONTROL, "w-full")}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="关键字，回车搜索"
            value={draft}
          />
        </form>
        <LogsMenu
          amount={{
            label: "时间范围",
            value: range,
            options: RANGES,
            onChange: (value) => {
              const picked = RANGES.find((item) => item.value === value);
              if (!picked) {
                return;
              }
              setRange(picked.value);
              // 换了范围，原来选的实例可能不在这段时间里
              if (parseScope(scope).instance) {
                setScope(ALL_SCOPE);
              }
            },
          }}
          mode={mode}
          onDownload={lines.length > 0 ? download : undefined}
          onModeChange={onModeChange}
        />
      </div>

      {coverage === "cluster-not-collected" && (
        <Notice onRealtime={onRealtime} title="这个集群没有启用日志采集">
          历史日志要先在集群的 agent 上启用采集（安装 agent 时设置
          alloy.enabled）。运行中实例的日志可以在「实时」里看。
        </Notice>
      )}
      {coverage === "namespace-not-collected" && (
        <Notice
          onRealtime={onRealtime}
          title={`命名空间 ${app.namespace} 不在日志采集范围内`}
        >
          集群 {app.environmentId} 在采集日志，但没有这个命名空间的。采集范围由
          agent 的 alloy.namespaces 决定。运行中实例的日志可以在「实时」里看。
        </Notice>
      )}
      {!notCollected && (
        <>
          <div className={LOG_AREA}>
            {error && `读取失败：${error}`}
            {!error && loading && lines.length === 0 && "加载中…"}
            {!(error || loading) &&
              lines.length === 0 &&
              "（这个时间范围里没有符合条件的日志）"}
            {lines.map((line, index) => (
              <LogRow
                color={colorOf(line.pod)}
                // biome-ignore lint/suspicious/noArrayIndexKey: 日志行没有编号，时间和内容都可能重复
                key={index}
                line={{
                  ...entryToLogLine(line),
                  instance: multiContainer.has(line.pod)
                    ? `${shortName(line.pod, app.release)}/${line.container}`
                    : shortName(line.pod, app.release),
                }}
              />
            ))}
          </div>
          <div className={FOOTER}>
            <span>
              历史 · {RANGES.find((item) => item.value === range)?.label} ·
              已显示 {lines.length} 行 · 最新的在上
              {lines.length > 0 && !next && "，没有更早的了"}
            </span>
            {next && (
              <Button
                className="h-[30px] rounded-lg px-2.5 text-[13px] shadow-none"
                disabled={loading}
                onClick={loadMore}
                variant="outline"
              >
                {loading ? "加载中…" : "加载更早的"}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
