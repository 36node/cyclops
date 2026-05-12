"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useRouter, useSearchParams } from "next/navigation";
import type React from "react";
import { useMemo, useTransition } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";

import { formatPercent } from "./format";
import type { NodeMetricSeries, NodeMetricsRange } from "./types";

const rangeOptions = [
  { label: "过去24小时", value: "24h" },
  { label: "过去7天", value: "7d" },
  { label: "过去30天", value: "30d" },
] satisfies { label: string; value: NodeMetricsRange }[];

// 前 5 个用 design system 的 chart token（响应 light/dark 主题）；
// 超出后用黄金角自动延伸 hue，从 270° 起步避开前 5 个 chart token 已覆盖的色相段
// (≈12/28/41/173/200)，保证任意节点数下颜色都不重复且彼此可分辨。
const BASE_CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

const GOLDEN_ANGLE_DEG = 137.508;
const EXTENDED_HUE_START = 270;

function getChartColor(index: number): string {
  if (index < BASE_CHART_COLORS.length) {
    return BASE_CHART_COLORS[index];
  }
  const offset = index - BASE_CHART_COLORS.length;
  const hue = (EXTENDED_HUE_START + offset * GOLDEN_ANGLE_DEG) % 360;
  return `hsl(${hue.toFixed(1)}, 65%, 50%)`;
}

function buildChartData(series: NodeMetricSeries[]) {
  const rowsByTime = new Map<number, Record<string, number>>();

  series.forEach((item, seriesIndex) => {
    const key = `node_${seriesIndex}`;
    for (const point of item.points) {
      const row =
        rowsByTime.get(point.t) ??
        ({ timestamp: point.t } as Record<string, number>);
      row[key] = Number((point.v * 100).toFixed(2));
      rowsByTime.set(point.t, row);
    }
  });

  return [...rowsByTime.values()].sort(
    (left, right) => left.timestamp - right.timestamp
  );
}

function formatXAxisTick(timestamp: number, range: NodeMetricsRange) {
  const date = new Date(timestamp);
  if (range === "24h") {
    return `${String(date.getHours()).padStart(2, "0")}:00`;
  }
  // 跨天的范围只显示月/日，避免 X 轴标签过长拥挤
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day}`;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

type XAxisConfig = { domain: [number, number]; ticks: number[] };

// 根据当前 range 决定 X 轴的刻度密度和可视范围：
//  - 24h: 本地时区每 2 小时一个偶数整点
//  - 7d:  每天 00:00 一个 tick；domain 固定为 dataMax 往前 7 天
//  - 30d: 每 4 天 00:00 一个 tick；domain 固定为 dataMax 往前 30 天
// 7d/30d 把 domain 固定后，数据短于区间时左侧自然留空，避免 recharts 自动
// 重排导致刻度密度变化。
function buildXAxisConfig(
  range: NodeMetricsRange,
  dataMin: number,
  dataMax: number
): XAxisConfig {
  if (range === "24h") {
    const start = new Date(dataMin);
    start.setMinutes(0, 0, 0);
    if (start.getTime() < dataMin) {
      start.setHours(start.getHours() + 1);
    }
    if (start.getHours() % 2 !== 0) {
      start.setHours(start.getHours() + 1);
    }
    const stepMs = 2 * HOUR_MS;
    const ticks: number[] = [];
    for (let t = start.getTime(); t <= dataMax; t += stepMs) {
      ticks.push(t);
    }
    return { domain: [dataMin, dataMax], ticks };
  }

  const daysSpan = range === "7d" ? 7 : 30;
  const stepDays = range === "7d" ? 1 : 4;
  const domainLeft = dataMax - daysSpan * DAY_MS;

  const dayAnchor = new Date(dataMax);
  dayAnchor.setHours(0, 0, 0, 0);

  const ticks: number[] = [];
  for (let t = dayAnchor.getTime(); t >= domainLeft; t -= stepDays * DAY_MS) {
    ticks.push(t);
  }
  return {
    domain: [domainLeft, dataMax],
    ticks: ticks.reverse(),
  };
}

const Y_AXIS_TICKS = [0, 20, 40, 60, 80, 100];

function buildChartConfig(series: NodeMetricSeries[]) {
  return Object.fromEntries(
    series.map((item, index) => [
      `node_${index}`,
      {
        color: getChartColor(index),
        label: item.label,
      },
    ])
  ) satisfies ChartConfig;
}

const DEFAULT_DESCRIPTION = "展示所选时间范围内波动图";

export function NodeMetricsCard({
  description = DEFAULT_DESCRIPTION,
  error,
  range,
  rangeParam,
  series,
  title,
}: {
  description?: string;
  error?: string;
  range: NodeMetricsRange;
  /** URL 查询参数名，用于让 CPU / 内存等多个图表保留各自独立的时间范围 */
  rangeParam: string;
  series: NodeMetricSeries[];
  title: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const chartData = useMemo(() => buildChartData(series), [series]);
  const chartConfig = useMemo(() => buildChartConfig(series), [series]);
  const xAxisConfig = useMemo(() => {
    const first = chartData[0];
    const last = chartData.at(-1);
    if (!(first && last)) {
      return;
    }
    return buildXAxisConfig(range, first.timestamp, last.timestamp);
  }, [chartData, range]);

  const handleRangeChange = (value: string) => {
    const params = new URLSearchParams(searchParams);
    params.set(rangeParam, value);
    startTransition(() => {
      router.replace(`/monitoring/nodes?${params.toString()}`);
    });
  };

  let content: React.ReactNode;
  if (error) {
    content = (
      <div className="flex h-[200px] items-center justify-center rounded-md border border-dashed text-muted-foreground text-sm">
        {error}
      </div>
    );
  } else if (chartData.length === 0) {
    content = (
      <div className="flex h-[200px] items-center justify-center rounded-md border border-dashed text-muted-foreground text-sm">
        暂无趋势数据
      </div>
    );
  } else {
    content = (
      <div className="space-y-3">
        <ChartContainer className="h-[200px] w-full" config={chartConfig}>
          <LineChart
            data={chartData}
            margin={{ bottom: 0, left: 0, right: 16, top: 4 }}
          >
            <CartesianGrid syncWithTicks vertical={false} />
            <XAxis
              axisLine={false}
              dataKey="timestamp"
              domain={xAxisConfig?.domain ?? ["dataMin", "dataMax"]}
              interval={xAxisConfig ? 0 : "preserveStartEnd"}
              minTickGap={xAxisConfig ? 0 : 28}
              tick={{ fill: "var(--foreground)", fontSize: 12 }}
              tickFormatter={(value) => formatXAxisTick(Number(value), range)}
              tickLine={false}
              tickMargin={8}
              ticks={xAxisConfig?.ticks}
              type="number"
            />
            <YAxis
              axisLine={false}
              domain={[0, 100]}
              interval={0}
              tick={{ fill: "var(--foreground)", fontSize: 12 }}
              tickFormatter={(value) => `${value}%`}
              tickLine={false}
              ticks={Y_AXIS_TICKS}
              width={40}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={(value, name, item) => (
                    <div className="flex w-full min-w-[160px] items-center justify-between gap-4">
                      <div className="flex items-center gap-1.5">
                        <span
                          aria-hidden
                          className="size-2.5 shrink-0 rounded-[2px]"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-muted-foreground">
                          {chartConfig[String(name)]?.label ?? name}
                        </span>
                      </div>
                      <span className="font-mono text-foreground">
                        {formatPercent(Number(value) / 100)}
                      </span>
                    </div>
                  )}
                  indicator="dot"
                  labelFormatter={(_value, payload) => {
                    const ts = payload?.[0]?.payload?.timestamp;
                    if (typeof ts !== "number") {
                      return null;
                    }
                    return new Date(ts).toLocaleString("zh-CN", {
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                    });
                  }}
                />
              }
            />
            {series.map((item, index) => {
              const key = `node_${index}`;
              return (
                <Line
                  activeDot={{ r: 3 }}
                  dataKey={key}
                  dot={false}
                  key={item.label}
                  stroke={`var(--color-${key})`}
                  strokeWidth={1.5}
                  type="monotone"
                />
              );
            })}
          </LineChart>
        </ChartContainer>
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5">
          {series.map((item, index) => (
            <div className="flex items-center gap-1" key={item.label}>
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: getChartColor(index) }}
              />
              <span className="text-foreground text-xs">{item.label}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex flex-row items-start justify-between gap-4 border-b py-5">
        <div className="space-y-1.5">
          <CardTitle className="text-base">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <Select
          disabled={isPending}
          onValueChange={handleRangeChange}
          value={range}
        >
          <SelectTrigger className="h-9 w-[180px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {rangeOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="p-6">{content}</CardContent>
    </Card>
  );
}
