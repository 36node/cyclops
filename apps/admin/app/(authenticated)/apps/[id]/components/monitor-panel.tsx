"use client";

import type { AppMetrics, AppMetricsRange } from "@repo/services/cyclops";
import {
  Button,
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  cn,
} from "@repo/ui";
import { useEffect, useMemo, useState } from "react";
import { Line, LineChart, XAxis, YAxis } from "recharts";

import { appMetricsAction } from "@/features/apps/action";

type Series = AppMetrics["cpu"];
type Point = { t: number; v: number };

const RANGES: { value: AppMetricsRange; label: string }[] = [
  { value: "1h", label: "1 小时" },
  { value: "24h", label: "24 小时" },
  { value: "7d", label: "7 天" },
];

const LINE_COLOR = "#2563eb";
const REFRESH_MS = 30_000;
const BYTES_PER_GIB = 1024 * 1024 * 1024;
const BYTES_PER_MB = 1000 * 1000;

/** 小数位跟着大小走：0.42、1.3、12.5 */
function compact(value: number): string {
  return value.toFixed(value < 1 ? 2 : 1);
}

const formatCores = (value: number) => `${compact(value)} 核`;
const formatMemory = (value: number) => `${compact(value / BYTES_PER_GIB)} GiB`;
const formatCount = (value: number) => `${Math.round(value)} 次`;
const formatRate = (value: number) => `${compact(value / BYTES_PER_MB)} MB/s`;

/** 几条线（每个实例一条）按时间点加成一条 */
function total(series: Series): Point[] {
  const sums = new Map<number, number>();
  for (const item of series) {
    for (const point of item.points) {
      sums.set(point.t, (sums.get(point.t) ?? 0) + point.v);
    }
  }
  return [...sums.entries()]
    .map(([t, v]) => ({ t, v }))
    .sort((left, right) => left.t - right.t);
}

const lastOf = (points: Point[]) => points.at(-1)?.v;

/** 网络的大数字：入 / 出各取最新的一个点 */
function networkNow(series: Series): string | null {
  const received = series.find((item) => item.label === "接收")?.points.at(-1);
  const sent = series.find((item) => item.label === "发送")?.points.at(-1);
  if (!(received && sent)) {
    return null;
  }
  return `${compact(received.v / BYTES_PER_MB)} / ${compact(sent.v / BYTES_PER_MB)} MB/s`;
}

function MetricCard({
  title,
  note,
  value,
  points,
  format,
}: {
  title: string;
  /** 标题右边的灰字；没有可说的就空着 */
  note?: string;
  /** 大数字；没有数据时为 null */
  value: string | null;
  points: Point[];
  format: (value: number) => string;
}) {
  const config = useMemo(
    () => ({ v: { label: title, color: LINE_COLOR } }) satisfies ChartConfig,
    [title]
  );

  return (
    <div className="rounded-[10px] border px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-[13px]">{title}</span>
        <span className="text-muted-foreground text-xs">{note}</span>
      </div>
      <div className="mt-1 font-semibold text-xl">{value ?? "—"}</div>
      {points.length === 0 ? (
        <div className="mt-2 flex h-[70px] items-center border-b text-muted-foreground text-xs">
          这段时间没有数据
        </div>
      ) : (
        <ChartContainer
          aria-label={`${title}趋势`}
          className="mt-2 aspect-auto h-[70px] w-full border-b"
          config={config}
        >
          <LineChart
            data={points}
            margin={{ left: 0, right: 0, top: 4, bottom: 2 }}
          >
            <XAxis
              dataKey="t"
              domain={["dataMin", "dataMax"]}
              hide
              type="number"
            />
            <YAxis domain={[0, "auto"]} hide />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={(amount) => (
                    <div className="flex w-full min-w-36 items-center justify-between gap-4">
                      <span className="text-muted-foreground">{title}</span>
                      <span className="font-mono">
                        {format(Number(amount))}
                      </span>
                    </div>
                  )}
                  labelFormatter={(_label, payload) => {
                    const at = payload?.[0]?.payload?.t;
                    return typeof at === "number"
                      ? new Date(at).toLocaleString("zh-CN")
                      : null;
                  }}
                />
              }
            />
            <Line
              dataKey="v"
              dot={false}
              isAnimationActive={false}
              stroke={LINE_COLOR}
              strokeLinejoin="round"
              strokeWidth={2}
              type="linear"
            />
          </LineChart>
        </ChartContainer>
      )}
    </div>
  );
}

function MetricCards({
  metrics,
  rangeLabel,
}: {
  metrics: AppMetrics;
  rangeLabel: string;
}) {
  const cpu = useMemo(() => total(metrics.cpu), [metrics.cpu]);
  const memory = useMemo(() => total(metrics.memory), [metrics.memory]);
  const restarts = useMemo(() => total(metrics.restarts), [metrics.restarts]);
  const network = useMemo(() => total(metrics.network), [metrics.network]);
  const cpuNow = lastOf(cpu);
  const memoryNow = lastOf(memory);
  const restartCount = restarts.reduce((sum, point) => sum + point.v, 0);

  return (
    <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(420px,100%),1fr))] gap-3">
      <MetricCard
        format={formatCores}
        points={cpu}
        title="CPU"
        value={cpuNow === undefined ? null : formatCores(cpuNow)}
      />
      <MetricCard
        format={formatMemory}
        points={memory}
        title="内存"
        value={memoryNow === undefined ? null : formatMemory(memoryNow)}
      />
      <MetricCard
        format={formatCount}
        note={`近 ${rangeLabel}`}
        points={restarts}
        title="容器重启"
        value={restarts.length === 0 ? null : formatCount(restartCount)}
      />
      <MetricCard
        format={formatRate}
        note="入 / 出"
        points={network}
        title="网络流量"
        value={networkNow(metrics.network)}
      />
    </div>
  );
}

export function MonitorPanel({ appId }: { appId: string }) {
  const [range, setRange] = useState<AppMetricsRange>("1h");
  const [metrics, setMetrics] = useState<AppMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      const result = await appMetricsAction({ id: appId, range });
      if (stopped) {
        return;
      }
      if (result.success) {
        setMetrics(result.data);
        setError(result.data.error ?? null);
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
  }, [appId, range]);

  const rangeLabel =
    RANGES.find((item) => item.value === range)?.label ?? range;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-muted-foreground">
          只统计这个应用的容器，数据来自所在集群
        </span>
        <div className="flex gap-1.5">
          {RANGES.map((item) => (
            <Button
              aria-pressed={range === item.value}
              className={cn(
                "h-[30px] rounded-lg px-2.5 text-[13px] shadow-none",
                range === item.value &&
                  "bg-neutral-200 hover:bg-neutral-200 dark:bg-neutral-700 dark:hover:bg-neutral-700"
              )}
              key={item.value}
              onClick={() => setRange(item.value)}
              variant="outline"
            >
              {item.label}
            </Button>
          ))}
        </div>
      </div>
      {error && (
        <div className="mt-3 rounded-md border border-dashed p-3 text-muted-foreground text-sm">
          有数据没查出来：{error}
        </div>
      )}
      {metrics ? (
        <MetricCards metrics={metrics} rangeLabel={rangeLabel} />
      ) : (
        !error && (
          <div className="mt-4 text-muted-foreground text-sm">加载中…</div>
        )
      )}
    </div>
  );
}
