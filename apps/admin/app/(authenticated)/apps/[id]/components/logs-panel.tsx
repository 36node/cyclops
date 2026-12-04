"use client";

import type { AppDetail } from "@repo/services/deploy";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useEffect, useMemo, useState } from "react";

import { readLogsAction } from "@/features/deploy/action";

const REFRESH_MS = 3000;
const ALL = "__all__";
const TAILS = [200, 500, 2000];
const APP_PROFILE = "default";

export function LogsPanel({ app }: { app: AppDetail }) {
  const workloads = app.live?.workloads ?? [];
  const [service, setService] = useState(ALL);
  const [instance, setInstance] = useState(ALL);
  const [tail, setTail] = useState(TAILS[0] ?? 200);
  const [keyword, setKeyword] = useState("");
  const [paused, setPaused] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const instances = useMemo(
    () =>
      workloads
        .filter((item) => service === ALL || item.name === service)
        .flatMap((item) => item.instances.map((pod) => pod.name)),
    [workloads, service]
  );

  useEffect(() => {
    if (paused) {
      return;
    }
    let stopped = false;
    const load = async () => {
      const result = await readLogsAction({
        appId: app.key,
        environmentId: app.environmentId,
        profile: APP_PROFILE,
        ...(service !== ALL && { service }),
        ...(instance !== ALL && { instance }),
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
  }, [app.key, app.environmentId, service, instance, tail, paused]);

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
      <div className="rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
        应用没有部署在集群里，没有日志可看。
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          onValueChange={(value) => {
            setService(value);
            setInstance(ALL);
          }}
          value={service}
        >
          <SelectTrigger aria-label="服务" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>全部服务</SelectItem>
            {workloads.map((item) => (
              <SelectItem key={item.name} value={item.name}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select onValueChange={setInstance} value={instance}>
          <SelectTrigger aria-label="实例" className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>全部实例</SelectItem>
            {instances.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          onValueChange={(value) => setTail(Number(value))}
          value={String(tail)}
        >
          <SelectTrigger aria-label="行数" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TAILS.map((count) => (
              <SelectItem key={count} value={String(count)}>
                最近 {count} 行
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          aria-label="搜索日志"
          className="max-w-64"
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="关键字，如 error 或 timeout"
          value={keyword}
        />
        <Button onClick={() => setPaused(!paused)} variant="outline">
          {paused ? "继续刷新" : "暂停刷新"}
        </Button>
        <Button
          disabled={shown.length === 0}
          onClick={download}
          variant="outline"
        >
          下载
        </Button>
      </div>
      <pre className="scrollbar-custom mt-3 h-[28rem] overflow-auto whitespace-pre-wrap break-all rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-5">
        {error && `读取失败：${error}`}
        {!error && shown.length > 0 && shown.join("\n")}
        {!error && shown.length === 0 && (loaded ? "（没有日志）" : "加载中…")}
      </pre>
      <div className="mt-2 text-muted-foreground text-xs">
        {paused ? "已暂停刷新" : "每 3 秒刷新"} · 日志由集群里的 agent
        直接读取，只能看到实例还保留着的部分
      </div>
    </div>
  );
}
