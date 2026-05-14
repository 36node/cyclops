import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui";
import { cn } from "@repo/ui/lib/utils";
import Link from "next/link";

import type { StorageClusterStatus } from "./types";

const statusConfig = {
  ERROR: {
    borderClassName: "border-destructive",
    textClassName: "text-destructive",
  },
  HEALTHY: {
    borderClassName: "border-success",
    textClassName: "text-success",
  },
  WARNING: {
    borderClassName: "border-warning",
    textClassName: "text-warning",
  },
} satisfies Record<
  StorageClusterStatus,
  { borderClassName: string; textClassName: string }
>;

type StorageClusterCardProps = {
  error?: string;
  status: StorageClusterStatus | null;
};

export function StorageClusterCard({ error, status }: StorageClusterCardProps) {
  const config = status ? statusConfig[status] : undefined;

  return (
    <Card className="gap-0 py-0 shadow-sm">
      <CardHeader className="p-6 pb-0">
        <CardTitle className="text-base">存储集群状态</CardTitle>
        <CardDescription className="pt-1.5 text-sm">
          详细情况请访问
          <Link className="underline" href="/monitoring/storages">
            存储集群系统
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex min-h-[234px] items-center justify-center px-6 lg:px-12">
        <div
          className={cn(
            "flex h-[148px] w-full items-center justify-center rounded-lg border px-4",
            config?.borderClassName ?? "border-border"
          )}
        >
          <span
            className={cn(
              "truncate text-center font-semibold text-5xl leading-tight lg:text-[72px] lg:leading-[72px]",
              config?.textClassName ?? "text-muted-foreground"
            )}
          >
            {status ?? (error ? "加载失败" : "暂无数据")}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
