"use client";

import type { AppLogLine, AppLogsRange } from "@repo/services/cyclops";
import type { AppDetail } from "@repo/services/deploy";
import {
  Button,
  cn,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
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
import { ACTION, CONTROL, INSTANCE_COLORS, LOG_AREA, LogRow } from "./log-view";

const ALL = "__all__";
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
  service: string;
  instance: string;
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

/**
 * Pod 属于哪个服务：Pod 名以「服务名-」开头；有几个都匹配时取名字最长的
 * （web 和 web-worker 两个服务，web-worker-xxx 属于后者）。
 */
function serviceOf(pod: string, services: string[]): string | null {
  let best: string | null = null;
  for (const name of services) {
    if (pod.startsWith(`${name}-`) && name.length > (best?.length ?? 0)) {
      best = name;
    }
  }
  return best;
}

function request(appId: string, filter: Filter) {
  return {
    id: appId,
    range: filter.range,
    ...(filter.service !== ALL && { service: filter.service }),
    ...(filter.instance !== ALL && { instance: filter.instance }),
    ...(filter.keyword && { keyword: filter.keyword }),
  };
}

/** 条件变了就从头取；loadMore 接着往更早的取 */
function useHistoryLogs(appId: string, filter: Filter) {
  const [state, setState] = useState<LogsState>(EMPTY);
  const { range, service, instance, keyword } = filter;
  // 每换一次条件加一：还在路上的「加载更早的」回来时发现对不上，就不往上接
  const generation = useRef(0);

  useEffect(() => {
    let stopped = false;
    generation.current += 1;
    setState(EMPTY);
    appLogsAction(request(appId, { range, service, instance, keyword })).then(
      (result) => {
        if (stopped) {
          return;
        }
        setState(
          result.success
            ? { ...result.data, error: null, loading: false }
            : { ...EMPTY, error: result.error.message, loading: false }
        );
      }
    );
    return () => {
      stopped = true;
    };
  }, [appId, range, service, instance, keyword]);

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
  initialService: string;
  /** 「实时 / 历史」切换，放在工具条最前面 */
  modeSwitch: ReactNode;
  onRealtime: () => void;
};

export function HistoryLogs({
  app,
  initialService,
  modeSwitch,
  onRealtime,
}: HistoryLogsProps) {
  const [range, setRange] = useState<AppLogsRange>("24h");
  const [service, setService] = useState(initialService);
  const [instance, setInstance] = useState(ALL);
  const [draft, setDraft] = useState("");
  const [keyword, setKeyword] = useState("");
  const { lines, next, coverage, error, loading, loadMore } = useHistoryLogs(
    app.id,
    { range, service, instance, keyword }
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
  const instances = useMemo(() => {
    const names = [...new Set([...running, ...pods])].sort();
    return service === ALL
      ? names
      : names.filter((name) => serviceOf(name, services) === service);
  }, [running, pods, service, services]);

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
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {modeSwitch}
        <Select
          onValueChange={(value) => {
            setService(value);
            setInstance(ALL);
          }}
          value={service}
        >
          <SelectTrigger aria-label="服务" className={cn(CONTROL, "w-44")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>全部服务</SelectItem>
            {services.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select onValueChange={setInstance} value={instance}>
          <SelectTrigger aria-label="实例" className={cn(CONTROL, "w-60")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>全部实例</SelectItem>
            {instances.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
                {/* 没有集群上报的状态时不知道哪些还在，不标 */}
                {app.live && !running.has(name) && "（已不存在）"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          onValueChange={(value) => {
            setRange(value as AppLogsRange);
            setInstance(ALL);
          }}
          value={range}
        >
          <SelectTrigger aria-label="时间范围" className={cn(CONTROL, "w-36")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANGES.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <form className="flex min-w-[200px] flex-1 gap-2" onSubmit={search}>
          <Input
            aria-label="搜索历史日志"
            className={cn(CONTROL, "w-full")}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="关键字，回车搜索"
            value={draft}
          />
          <Button className={ACTION} type="submit" variant="outline">
            搜索
          </Button>
        </form>
        <Button
          className={ACTION}
          disabled={lines.length === 0}
          onClick={download}
          variant="outline"
        >
          下载
        </Button>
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
          <pre className={LOG_AREA}>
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
                    ? `${line.pod}/${line.container}`
                    : line.pod,
                }}
              />
            ))}
          </pre>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
            <span>
              来自 Loki 里保存的日志，最新的在上 · 已显示 {lines.length} 行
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
