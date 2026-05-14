"use client";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  type ChartConfig,
  ChartContainer,
} from "@repo/ui";
import type React from "react";
import { PolarAngleAxis, RadialBar, RadialBarChart } from "recharts";

import { formatBytes } from "../storages/format";
import type { ClusterResourceSummary } from "./types";

type ResourceMetricKey =
  | "usage"
  | "requests"
  | "limits"
  | "allocatable"
  | "capacity";

const metricConfig = [
  { color: "var(--chart-2)", key: "usage", label: "Usage" },
  { color: "var(--chart-3)", key: "requests", label: "Requests" },
  { color: "var(--chart-5)", key: "limits", label: "Limits" },
  {
    color: "var(--chart-1)",
    key: "allocatable",
    label: "Allocatable Capacity",
  },
  { color: "var(--chart-4)", key: "capacity", label: "Capacity" },
] satisfies {
  color: string;
  key: ResourceMetricKey;
  label: string;
}[];

const chartConfig = Object.fromEntries(
  metricConfig.map((metric) => [
    metric.key,
    { color: metric.color, label: metric.label },
  ])
) satisfies ChartConfig;

export type ClusterResourceFormat = "cpu" | "bytes";

function formatCpu(value: number) {
  if (!Number.isFinite(value)) {
    return "0.00";
  }
  return value.toFixed(2);
}

const formatters: Record<ClusterResourceFormat, (value: number) => string> = {
  bytes: formatBytes,
  cpu: formatCpu,
};

type ClusterResourceCardProps = {
  error?: string;
  format: ClusterResourceFormat;
  summary: ClusterResourceSummary;
  title: string;
};

export function ClusterResourceCard({
  error,
  format,
  summary,
  title,
}: ClusterResourceCardProps) {
  const formatValue = formatters[format];
  const hasData = summary.capacity > 0;
  const data = metricConfig.map((metric) => {
    const value = summary[metric.key];
    return {
      ...metric,
      fill: metric.color,
      percent: hasData ? Math.min(100, (value / summary.capacity) * 100) : 0,
      value,
    };
  });
  let content: React.ReactNode;
  if (error) {
    content = (
      <div className="flex h-[200px] w-full items-center justify-center rounded-md border border-dashed text-muted-foreground text-sm">
        {error}
      </div>
    );
  } else if (hasData) {
    content = (
      <div className="flex flex-col items-center justify-center gap-4 lg:flex-row lg:gap-8">
        <ChartContainer className="size-[250px]" config={chartConfig}>
          <RadialBarChart
            barSize={11}
            cx="50%"
            cy="50%"
            data={data}
            endAngle={-270}
            innerRadius={28}
            outerRadius={100}
            startAngle={90}
          >
            <PolarAngleAxis
              domain={[0, 100]}
              tick={false}
              tickLine={false}
              type="number"
            />
            <RadialBar
              background={{ fill: "var(--muted)" }}
              cornerRadius={0}
              dataKey="percent"
            />
          </RadialBarChart>
        </ChartContainer>
        <div className="flex w-full max-w-[260px] flex-col gap-2 lg:w-[190px]">
          {data.map((metric) => (
            <div className="flex items-center gap-1" key={metric.key}>
              <span
                className="size-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: metric.color }}
              />
              <span className="text-foreground text-xs leading-4">
                {metric.label}: {formatValue(metric.value)}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  } else {
    content = (
      <div className="flex h-[200px] w-full items-center justify-center rounded-md border border-dashed text-muted-foreground text-sm">
        暂无资源数据
      </div>
    );
  }

  return (
    <Card className="gap-0 py-0 shadow-sm">
      <CardHeader className="p-6 pb-0">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex min-h-[282px] items-center justify-center px-6 pb-6 lg:pb-0">
        {content}
      </CardContent>
    </Card>
  );
}
