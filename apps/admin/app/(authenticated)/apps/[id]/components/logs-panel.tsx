"use client";

import type { AppDetail, Workload } from "@repo/services/deploy";
import { Button, cn, Input } from "@repo/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { readLogsAction } from "@/features/deploy/action";
import { HistoryLogs } from "./history-logs";
import { parseLogLine } from "./log-lines";
import {
  ALL_SCOPE,
  instanceScope,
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

const REFRESH_MS = 3000;
const TAILS = [200, 500, 2000];
const APP_PROFILE = "default";
/** 离底部这么近就算停在底部 */
const BOTTOM_SLACK_PX = 24;

type LogsPanelProps = {
  app: AppDetail;
  /** 从「服务」里点「日志」过来时带的服务和实例 */
  initialService?: string | null;
  initialInstance?: string | null;
};

/** 实例名 → 它的服务是第几个，用来挑颜色 */
function colorIndex(workloads: Workload[]): Map<string, number> {
  const index = new Map<string, number>();
  workloads.forEach((workload, position) => {
    for (const instance of workload.instances) {
      index.set(instance.name, position);
    }
  });
  return index;
}

/** 按固定间隔重新取最近的日志；暂停时不取 */
function useLogs(
  app: AppDetail,
  filter: { scope: string; tail: number },
  paused: boolean
) {
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { key, environmentId } = app;
  const { scope, tail } = filter;

  useEffect(() => {
    if (paused) {
      return;
    }
    let stopped = false;
    const { service, instance } = parseScope(scope);
    // 上一次还没回来就不再发：agent 慢的时候请求不会越积越多
    let busy = false;
    const load = async () => {
      if (busy) {
        return;
      }
      busy = true;
      const result = await readLogsAction({
        appId: key,
        environmentId,
        profile: APP_PROFILE,
        ...(service && { service }),
        ...(instance && { instance }),
        tail,
      });
      busy = false;
      if (stopped) {
        return;
      }
      setLoaded(true);
      if (result.success) {
        setLines(result.data);
        setError(null);
      } else {
        setError(result.error.message);
      }
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [key, environmentId, scope, tail, paused]);

  return { lines, error, loaded };
}

function LogView({
  lines,
  error,
  loaded,
  colors,
  fallbackInstance,
  release,
}: {
  lines: string[];
  error: string | null;
  loaded: boolean;
  colors: Map<string, number>;
  fallbackInstance: string | null;
  release: string;
}) {
  const parsed = useMemo(
    () => lines.map((line) => parseLogLine(line, fallbackInstance)),
    [lines, fallbackInstance]
  );
  const colorOf = (instance: string | null) =>
    INSTANCE_COLORS[
      (colors.get(instance ?? "") ?? 0) % INSTANCE_COLORS.length
    ] ?? "";
  const empty = loaded ? "（没有日志）" : "加载中…";

  // 最新的在最下面：停在底部时跟着新日志往下滚；往上翻了就不动，翻回底部再继续跟
  const area = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 行变了才需要重新滚
  useLayoutEffect(() => {
    const node = area.current;
    if (node && atBottom.current) {
      node.scrollTop = node.scrollHeight;
    }
  }, [parsed]);

  return (
    <div
      className={LOG_AREA}
      onScroll={(event) => {
        const node = event.currentTarget;
        atBottom.current =
          node.scrollHeight - node.scrollTop - node.clientHeight <
          BOTTOM_SLACK_PX;
      }}
      ref={area}
    >
      {error && `读取失败：${error}`}
      {!error && parsed.length === 0 && empty}
      {!error &&
        parsed.map((line, index) => (
          <LogRow
            color={colorOf(line.instance)}
            // biome-ignore lint/suspicious/noArrayIndexKey: 日志行没有编号，内容也可能重复
            key={index}
            line={{
              ...line,
              instance: line.instance && shortName(line.instance, release),
            }}
          />
        ))}
    </div>
  );
}

type ModeProps = { mode: LogsMode; onModeChange: (mode: LogsMode) => void };

function RealtimeLogs({
  app,
  initialService,
  initialInstance,
  mode,
  onModeChange,
}: LogsPanelProps & ModeProps) {
  const workloads = app.live?.workloads ?? [];
  const [scope, setScope] = useState(() => {
    if (initialInstance) {
      return instanceScope(initialInstance);
    }
    return workloads.some((item) => item.name === initialService) &&
      initialService
      ? serviceScope(initialService)
      : ALL_SCOPE;
  });
  const [tail, setTail] = useState(TAILS[0] ?? 200);
  const [keyword, setKeyword] = useState("");
  const [paused, setPaused] = useState(false);
  const { lines, error, loaded } = useLogs(app, { scope, tail }, paused);

  const { instance } = parseScope(scope);
  const groups = useMemo(() => {
    const live = app.live?.workloads ?? [];
    const result: ScopeGroup[] = live.map((item) => ({
      service: item.name,
      instances: item.instances.map((pod) => ({ name: pod.name })),
    }));
    // 带过来的实例可能已经不在了（重启后换了名字），仍然列出来，读的时候会说找不到
    if (
      instance &&
      !result.some((g) => g.instances.some((i) => i.name === instance))
    ) {
      const owner = serviceOf(
        instance,
        live.map((item) => item.name)
      );
      const group = result.find((item) => item.service === owner);
      if (group) {
        group.instances.unshift({ name: instance });
      } else {
        result.push({ service: null, instances: [{ name: instance }] });
      }
    }
    return result;
  }, [app.live, instance]);
  const colors = useMemo(
    () => colorIndex(app.live?.workloads ?? []),
    [app.live]
  );

  const shown = useMemo(() => {
    const needle = keyword.trim().toLowerCase();
    if (!needle) {
      return lines;
    }
    // 按界面上显示的内容筛：实例名去掉了应用名前缀，不然输入应用名会匹配每一行
    return lines.filter((line) => {
      const parsed = parseLogLine(line, instance);
      const name = parsed.instance
        ? shortName(parsed.instance, app.release)
        : "";
      return `${parsed.time ?? ""} ${name} ${parsed.text}`
        .toLowerCase()
        .includes(needle);
    });
  }, [lines, keyword, instance, app.release]);

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([shown.join("\n")], { type: "text/plain" })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${app.release}.log`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (app.status === "not-deployed" || app.status === "uninstalled") {
    return (
      <div>
        <div className="flex">
          <LogsMenu mode={mode} onModeChange={onModeChange} />
        </div>
        <div className="mt-3 rounded-[10px] border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
          <p>应用没有部署在集群里，没有实时日志。</p>
          <Button
            className={cn(ACTION, "mt-4 text-foreground")}
            onClick={() => onModeChange("history")}
            variant="outline"
          >
            看历史日志
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={LOGS_ROOT}>
      <div className="flex flex-wrap items-center gap-2">
        <ScopeSelect
          groups={groups}
          onChange={setScope}
          release={app.release}
          value={scope}
        />
        <div className={SEARCH_BOX}>
          <Input
            aria-label="在已显示的日志里筛选"
            className={cn(CONTROL, "w-full")}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="在已显示的行里筛选"
            value={keyword}
          />
        </div>
        <LogsMenu
          amount={{
            label: "行数",
            value: String(tail),
            options: TAILS.map((count) => ({
              value: String(count),
              label: `最近 ${count} 行`,
            })),
            onChange: (value) => setTail(Number(value)),
          }}
          mode={mode}
          onDownload={shown.length > 0 ? download : undefined}
          onModeChange={onModeChange}
          pause={{ paused, onToggle: () => setPaused(!paused) }}
        />
      </div>
      <LogView
        colors={colors}
        error={error}
        fallbackInstance={instance}
        lines={shown}
        loaded={loaded}
        release={app.release}
      />
      <div className={FOOTER}>
        实时 · 最近 {tail} 行 · {paused ? "已暂停刷新" : "每 3 秒刷新"} ·
        最新的在下
      </div>
    </div>
  );
}

export function LogsPanel(props: LogsPanelProps) {
  const [mode, setMode] = useState<LogsMode>("realtime");
  const { app, initialService } = props;
  const service = (app.live?.workloads ?? []).some(
    (item) => item.name === initialService
  )
    ? (initialService ?? null)
    : null;

  return mode === "history" ? (
    <HistoryLogs
      app={app}
      initialService={service}
      mode={mode}
      onModeChange={setMode}
    />
  ) : (
    <RealtimeLogs {...props} mode={mode} onModeChange={setMode} />
  );
}
