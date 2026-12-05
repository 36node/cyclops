"use client";

import type { AppSummary } from "@repo/services/deploy";
import {
  Badge,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { APP_STATUS, describeOperation } from "@/features/apps";

type AppsTableProps = { apps: AppSummary[]; clusters: string[] };

type View = "all" | "problems";

function describeServices(app: AppSummary): string {
  const workloads = app.live?.workloads ?? [];
  if (workloads.length === 0) {
    return "—";
  }
  // 定时任务不算服务
  const services = workloads.filter((item) => item.kind !== "CronJob");
  const notReady = services.filter((item) => item.ready < item.desired).length;
  return `${services.length} 个，${notReady === 0 ? "全部就绪" : `${notReady} 个未就绪`}`;
}

export function AppsTable({ apps, clusters }: AppsTableProps) {
  const [query, setQuery] = useState("");
  const [cluster, setCluster] = useState("all");
  const [view, setView] = useState<View>("all");

  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return apps.filter(
      (app) =>
        (cluster === "all" || app.environmentId === cluster) &&
        (view === "all" || APP_STATUS[app.status].problem) &&
        (keyword === "" ||
          app.name.includes(keyword) ||
          app.id.includes(keyword))
    );
  }, [apps, query, cluster, view]);

  return (
    <>
      <div className="mt-5 flex flex-wrap gap-2">
        <Input
          aria-label="搜索应用"
          className="max-w-xs"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按名称或 id 搜索"
          value={query}
        />
        <Select onValueChange={setCluster} value={cluster}>
          <SelectTrigger aria-label="按集群筛选" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部集群</SelectItem>
            {clusters.map((id) => (
              <SelectItem key={id} value={id}>
                {id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select onValueChange={(value) => setView(value as View)} value={view}>
          <SelectTrigger aria-label="视图" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部应用</SelectItem>
            <SelectItem value="problems">有问题的</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="mt-4 rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>应用</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>集群与命名空间</TableHead>
              <TableHead>Chart 与版本</TableHead>
              <TableHead>服务</TableHead>
              <TableHead>最近操作</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">进入</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((app) => (
              <TableRow key={app.id}>
                <TableCell>
                  <Link
                    className="font-semibold hover:underline"
                    href={`/apps/${app.id}`}
                  >
                    {app.name}
                  </Link>
                  <div className="font-mono text-muted-foreground text-xs">
                    {app.id}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={APP_STATUS[app.status].variant}>
                    {APP_STATUS[app.status].label}
                  </Badge>
                  {app.statusNote && (
                    <div className="mt-1 max-w-56 whitespace-normal text-destructive text-xs">
                      {app.statusNote}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <Badge className="font-mono" variant="secondary">
                    {app.environmentId}
                  </Badge>
                  <div className="mt-1 font-mono text-muted-foreground text-xs">
                    {app.namespace}
                  </div>
                </TableCell>
                <TableCell>
                  {app.chartName}{" "}
                  <span className="font-mono text-sm">
                    {app.chartVersion ?? "—"}
                  </span>
                </TableCell>
                <TableCell>{describeServices(app)}</TableCell>
                <TableCell>
                  <div>{describeOperation(app.lastOperation)}</div>
                  <div className="text-muted-foreground text-xs">
                    {app.lastOperation?.operator ?? ""}
                  </div>
                </TableCell>
                <TableCell>
                  <Link
                    aria-label={`进入 ${app.name}`}
                    href={`/apps/${app.id}`}
                  >
                    <ChevronRightIcon className="size-4 text-muted-foreground" />
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length === 0 && (
          <div className="px-6 py-12 text-center">
            <div className="font-medium">
              {apps.length === 0 ? "还没有应用" : "没有符合条件的应用"}
            </div>
            <div className="mt-1 text-muted-foreground text-sm">
              {apps.length === 0
                ? "点右上角的「新建应用」，填一个 helm chart 的地址就能部署。"
                : "换一个筛选条件，或者新建一个应用。"}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
