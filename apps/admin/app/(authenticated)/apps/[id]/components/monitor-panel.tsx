"use client";

import type { AppMetrics, AppMetricsRange } from "@repo/services/cyclops";
import {
  Button,
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@repo/ui";
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";

import { appMetricsAction } from "@/features/apps/action";

type Series = AppMetrics["cpu"];

const RANGES: { value: AppMetricsRange; label: string }[] = [
  { value: "1h", label: "1 小时" },
  { value: "6h", label: "6 小时" },
  { value: "24h", label: "24 小时" },
  { value: "7d", label: "7 天" },
];

const COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];
const REFRESH_MS = 30_000;
const BYTES_PER_MIB = 1024 * 1024;
const BYTES_PER_KIB = 1024;

const formatCores = (value: number) =>
  value < 1 ? `${(value * 1000).toFixed(0)}m` : `${value.toFixed(2)} 核`;
const formatMemory = (value: number) =>
  `${(value / BYTES_PER_MIB).toFixed(0)} MiB`;
const formatCount = (value: number) => value.toFixed(0);
const formatRate = (value: number) =>
  value >= BYTES_PER_MIB
    ? `${(value / BYTES_PER_MIB).toFixed(1)} MiB/s`
    : `${(value / BYTES_PER_KIB).toFixed(1)} KiB/s`;

function toRows(series: Series) {
  const rows = new Map<number, Record<string, number>>();
  series.forEach((item, index) => {
    for (const point of item.points) {
      const row = rows.get(point.t) ?? { t: point.t };
      row[`s${index}`] = point.v;
      rows.set(point.t, row);
    }
  });
  return [...rows.values()].sort((left, right) => left.t - right.t);
}

function formatTick(value: number, range: AppMetricsRange) {
  const date = new Date(value);
  return range === "7d"
    ? `${date.getMonth() + 1}/${date.getDate()}`
    : date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function MetricChart({
  title,
  note,
  series,
  range,
  format,
}: {
  title: string;
  note: string;
  series: Series;
  range: AppMetricsRange;
  format: (value: number) => string;
}) {
  const rows = useMemo(() => toRows(series), [series]);
  const config = useMemo(
    () =>
      Object.fromEntries(
        series.map((item, index) => [
          `s${index}`,
          { label: item.label, color: COLORS[index % COLORS.length] },
        ])
      ) satisfies ChartConfig,
    [series]
  );

  return (
    <div className="rounded-lg border p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground text-xs">{note}</span>
      </div>
      {rows.length === 0 ? (
        <div className="mt-3 flex h-48 items-center justify-center rounded-md border border-dashed text-muted-foreground text-sm">
          这段时间没有数据
        </div>
      ) : (
        <>
          <ChartContainer className="mt-3 h-48 w-full" config={config}>
            <LineChart data={rows} margin={{ left: 0, right: 12, top: 4 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                axisLine={false}
                dataKey="t"
                domain={["dataMin", "dataMax"]}
                minTickGap={40}
                tickFormatter={(value) => formatTick(Number(value), range)}
                tickLine={false}
                type="number"
              />
              <YAxis
                axisLine={false}
                tickFormatter={(value) => format(Number(value))}
                tickLine={false}
                width={72}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(value, name) => (
                      <div className="flex w-full min-w-44 items-center justify-between gap-4">
                        <span className="text-muted-foreground">
                          {config[String(name)]?.label ?? name}
                        </span>
                        <span className="font-mono">
                          {format(Number(value))}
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
              {series.map((item, index) => (
                <Line
                  dataKey={`s${index}`}
                  dot={false}
                  isAnimationActive={false}
                  key={item.label}
                  stroke={`var(--color-s${index})`}
                  strokeWidth={1.5}
                  type="monotone"
                />
              ))}
            </LineChart>
          </ChartContainer>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {series.map((item, index) => (
              <span
                className="flex items-center gap-1 text-xs"
                key={item.label}
              >
                <span
                  aria-hidden
                  className="size-2 rounded-[2px]"
                  style={{ backgroundColor: COLORS[index % COLORS.length] }}
                />
                {item.label}
              </span>
            ))}
          </div>
        </>
      )}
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

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground text-sm">
          只统计这个应用的容器，数据来自所在集群
        </span>
        <div className="flex gap-1">
          {RANGES.map((item) => (
            <Button
              key={item.value}
              onClick={() => setRange(item.value)}
              size="sm"
              variant={range === item.value ? "default" : "outline"}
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
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <MetricChart
            format={formatCores}
            note="每个实例，5 分钟平均"
            range={range}
            series={metrics.cpu}
            title="CPU"
          />
          <MetricChart
            format={formatMemory}
            note="每个实例，实际占用"
            range={range}
            series={metrics.memory}
            title="内存"
          />
          <MetricChart
            format={formatCount}
            note="每个实例，每个时间段里的次数"
            range={range}
            series={metrics.restarts}
            title="重启次数"
          />
          <MetricChart
            format={formatRate}
            note="全部实例合计"
            range={range}
            series={metrics.network}
            title="网络"
          />
        </div>
      ) : (
        !error && (
          <div className="mt-4 text-muted-foreground text-sm">加载中…</div>
        )
      )}
    </div>
  );
}
