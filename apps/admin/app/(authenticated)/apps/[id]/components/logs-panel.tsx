"use client";

import type { AppDetail, Workload } from "@repo/services/deploy";
import { Button, cn, Input } from "@repo/ui";
import { Rows3Icon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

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
  INSTANCE_COLORS,
  LOG_AREA,
  LogRow,
  type LogsMode,
  ModeSwitch,
  OptionMenu,
} from "./log-view";

const REFRESH_MS = 3000;
const TAILS = [200, 500, 2000];
const APP_PROFILE = "default";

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
    const load = async () => {
      const result = await readLogsAction({
        appId: key,
        environmentId,
        profile: APP_PROFILE,
        ...(service && { service }),
        ...(instance && { instance }),
        tail,
      });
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
}: {
  lines: string[];
  error: string | null;
  loaded: boolean;
  colors: Map<string, number>;
  fallbackInstance: string | null;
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

  return (
    <pre className={LOG_AREA}>
      {error && `读取失败：${error}`}
      {!error && parsed.length === 0 && empty}
      {!error &&
        parsed.map((line, index) => (
          <LogRow
            color={colorOf(line.instance)}
            // biome-ignore lint/suspicious/noArrayIndexKey: 日志行没有编号，内容也可能重复
            key={index}
            line={line}
          />
        ))}
    </pre>
  );
}

function RealtimeLogs({
  app,
  initialService,
  initialInstance,
  modeSwitch,
}: LogsPanelProps & { modeSwitch: ReactNode }) {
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
    return needle
      ? lines.filter((line) => line.toLowerCase().includes(needle))
      : lines;
  }, [lines, keyword]);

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
        {modeSwitch}
        <div className="mt-3 rounded-[10px] border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
          应用没有部署在集群里，没有实时日志。以前的日志可以在「历史」里看。
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {modeSwitch}
        <ScopeSelect groups={groups} onChange={setScope} value={scope} />
        <div className="min-w-[200px] flex-1">
          <Input
            aria-label="搜索日志"
            className={cn(CONTROL, "w-full")}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="关键字，如 error 或 timeout"
            value={keyword}
          />
        </div>
        <Button
          className={ACTION}
          onClick={() => setPaused(!paused)}
          variant="outline"
        >
          {paused ? "继续刷新" : "暂停刷新"}
        </Button>
        <OptionMenu
          icon={<Rows3Icon className="size-4" />}
          label="行数"
          onChange={(value) => setTail(Number(value))}
          options={TAILS.map((count) => ({
            value: String(count),
            label: `最近 ${count} 行`,
          }))}
          value={String(tail)}
        />
        <Button
          className={ACTION}
          disabled={shown.length === 0}
          onClick={download}
          variant="outline"
        >
          下载
        </Button>
      </div>
      <LogView
        colors={colors}
        error={error}
        fallbackInstance={instance}
        lines={shown}
        loaded={loaded}
      />
      <div className="mt-2 text-muted-foreground text-xs">
        {paused ? "已暂停刷新" : "每 3 秒刷新"} · 日志由集群里的 agent
        直接读取，只能看到实例还保留着的部分
      </div>
    </div>
  );
}

export function LogsPanel(props: LogsPanelProps) {
  const [mode, setMode] = useState<LogsMode>("realtime");
  const { app, initialService } = props;
  const modeSwitch = <ModeSwitch mode={mode} onChange={setMode} />;
  const service = (app.live?.workloads ?? []).some(
    (item) => item.name === initialService
  )
    ? (initialService ?? null)
    : null;

  return mode === "history" ? (
    <HistoryLogs
      app={app}
      initialService={service}
      modeSwitch={modeSwitch}
      onRealtime={() => setMode("realtime")}
    />
  ) : (
    <RealtimeLogs {...props} modeSwitch={modeSwitch} />
  );
}
