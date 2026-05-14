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
import { Cell, Pie, PieChart } from "recharts";

import { formatBytes } from "../storages/format";
import type { StorageCapacitySummary } from "./types";

const chartConfig = {
  avail: {
    color: "var(--chart-4)",
    label: "Avail",
  },
  used: {
    color: "var(--chart-2)",
    label: "Used",
  },
} satisfies ChartConfig;

type StorageCapacityCardProps = {
  error?: string;
  summary: StorageCapacitySummary;
};

export function StorageCapacityCard({
  error,
  summary,
}: StorageCapacityCardProps) {
  const data = [
    {
      fill: "var(--chart-2)",
      key: "used",
      name: "Used",
      value: summary.usedBytes,
    },
    {
      fill: "var(--chart-4)",
      key: "avail",
      name: "Avail",
      value: summary.availBytes,
    },
  ];
  const hasData = summary.capacityBytes > 0;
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
          <PieChart>
            <Pie
              cx="50%"
              cy="50%"
              data={data}
              dataKey="value"
              innerRadius={0}
              outerRadius={96}
              strokeWidth={0}
            >
              {data.map((item) => (
                <Cell fill={item.fill} key={item.key} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
        <div className="flex flex-col gap-2">
          {data.map((item) => (
            <div className="flex items-center gap-1" key={item.key}>
              <span
                className="size-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: item.fill }}
              />
              <span className="text-foreground text-xs leading-4">
                {item.name}: {formatBytes(item.value)}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  } else {
    content = (
      <div className="flex h-[200px] w-full items-center justify-center rounded-md border border-dashed text-muted-foreground text-sm">
        暂无容量数据
      </div>
    );
  }

  return (
    <Card className="gap-0 py-0 shadow-sm">
      <CardHeader className="p-6 pb-0">
        <CardTitle className="text-base">存储容量</CardTitle>
      </CardHeader>
      <CardContent className="flex min-h-[282px] items-center justify-center px-6 pb-6 lg:pb-0">
        {content}
      </CardContent>
    </Card>
  );
}
