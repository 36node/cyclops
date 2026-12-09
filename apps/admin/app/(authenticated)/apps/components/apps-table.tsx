"use client";

import type { AppSummary } from "@repo/services/deploy";
import {
  cn,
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
import { useEffect, useMemo, useState } from "react";

import {
  FIELD,
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_LAST,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { APP_STATUS, appStatusLabel, describeOperation } from "@/features/apps";
import { latestChartVersionsAction } from "@/features/apps/latest-versions-action";
import { type AppsView, type AppsViewOption, ViewMenu } from "./view-menu";

type AppsTableProps = { apps: AppSummary[]; clusters: string[] };

type LatestVersions = Record<string, string | null>;

/** 查最新版本只跟这几样有关：5 秒一次的自动刷新不该重新去问 agent */
function chartKeyOf(apps: AppSummary[]): string {
  return apps
    .map((app) =>
      [app.id, app.environmentId, app.namespace, app.chartRef].join("|")
    )
    .join("\n");
}

/** 各应用的 chart 最新版本。挂载后查一次，应用有增减或换了 chart 再查；查到之前是空的 */
function useLatestVersions(apps: AppSummary[]): LatestVersions {
  const [latest, setLatest] = useState<LatestVersions>({});
  const chartKey = chartKeyOf(apps);

  useEffect(() => {
    if (chartKey === "") {
      setLatest({});
      return;
    }
    let cancelled = false;
    latestChartVersionsAction()
      .then((result) => {
        if (!cancelled && result.success) {
          setLatest(result.data);
        }
      })
      .catch(() => {
        // 查不到就不提示升级
      });
    return () => {
      cancelled = true;
    };
  }, [chartKey]);

  return latest;
}

/** 能升级到的版本（服务端按同组比出来的）；没有更新的、还没部署过、刚升到这个版本时返回 null */
function upgradeTarget(app: AppSummary, latest: LatestVersions): string | null {
  const version = latest[app.id];
  if (!(version && app.chartVersion) || version === app.chartVersion) {
    return null;
  }
  return version;
}

function matchesView(
  app: AppSummary,
  view: AppsView,
  latest: LatestVersions
): boolean {
  if (view === "problems") {
    return APP_STATUS[app.status].problem;
  }
  if (view === "upgradable") {
    return upgradeTarget(app, latest) !== null;
  }
  return true;
}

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
  const [view, setView] = useState<AppsView>("all");
  const latest = useLatestVersions(apps);

  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return apps.filter(
      (app) =>
        (cluster === "all" || app.environmentId === cluster) &&
        matchesView(app, view, latest) &&
        (keyword === "" ||
          app.name.includes(keyword) ||
          app.id.includes(keyword) ||
          (app.repository ?? "").toLowerCase().includes(keyword))
    );
  }, [apps, query, cluster, view, latest]);

  const views: AppsViewOption[] = [
    { key: "all", label: "全部应用", count: apps.length },
    {
      key: "problems",
      label: "有问题的",
      count: apps.filter((app) => matchesView(app, "problems", latest)).length,
    },
    {
      key: "upgradable",
      label: "可升级的",
      count: apps.filter((app) => matchesView(app, "upgradable", latest))
        .length,
    },
  ];

  return (
    <>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Input
          aria-label="搜索应用"
          className={cn("w-auto min-w-[220px] max-w-xs flex-1", FIELD)}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按名称或代码库搜索"
          value={query}
        />
        <Select onValueChange={setCluster} value={cluster}>
          <SelectTrigger aria-label="按集群筛选" className={FIELD}>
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
        <ViewMenu onChange={setView} options={views} value={view} />
      </div>

      <div className={cn("mt-4", TABLE_FRAME)}>
        <Table className="min-w-[820px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={cn(TH, TABLE_FIRST)}>应用</TableHead>
              <TableHead className={TH}>状态</TableHead>
              <TableHead className={TH}>集群与命名空间</TableHead>
              <TableHead className={TH}>Chart 与版本</TableHead>
              <TableHead className={TH}>服务</TableHead>
              <TableHead className={TH}>最近操作</TableHead>
              <TableHead className={cn(TH, TABLE_LAST, "w-10")}>
                <span className="sr-only">进入</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((app) => (
              <AppRow
                app={app}
                key={app.id}
                upgrade={upgradeTarget(app, latest)}
              />
            ))}
          </TableBody>
        </Table>
        {rows.length === 0 && (
          <div className="px-4 py-10 text-center">
            <div className="font-medium">
              {apps.length === 0 ? "还没有应用" : "没有符合条件的应用"}
            </div>
            <div className="mt-1 text-[13px] text-muted-foreground">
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

function AppRow({ app, upgrade }: { app: AppSummary; upgrade: string | null }) {
  const status = APP_STATUS[app.status];
  const href = `/apps/${app.id}`;

  return (
    <TableRow className={TABLE_ROW}>
      <TableCell className={cn(TD, TABLE_FIRST)}>
        <Link className="font-semibold" href={href}>
          {app.name}
        </Link>
        {app.repository && (
          <div className="mt-0.5 font-mono text-muted-foreground text-xs">
            {app.repository}
          </div>
        )}
        {app.blocked && (
          <div className="mt-1">
            <Tag tone="warn">有部署被拦下</Tag>
          </div>
        )}
      </TableCell>
      <TableCell className={TD}>
        <Tag tone={status.tone}>{appStatusLabel(app)}</Tag>
        {app.statusNote && (
          <div className="mt-1 max-w-[220px] whitespace-normal text-red-800 text-xs dark:text-red-300">
            {app.statusNote}
          </div>
        )}
      </TableCell>
      <TableCell className={TD}>
        <Tag mono>{app.environmentId}</Tag>
        <div className="mt-1 font-mono text-muted-foreground text-xs">
          {app.namespace}
        </div>
      </TableCell>
      <TableCell className={TD}>
        {app.chartName}{" "}
        <span className="font-medium">{app.chartVersion ?? "—"}</span>
        {upgrade && (
          <div className="mt-0.5 text-amber-800 text-xs dark:text-amber-300">
            可升级到 {upgrade}
          </div>
        )}
      </TableCell>
      <TableCell className={TD}>{describeServices(app)}</TableCell>
      <TableCell className={TD}>
        <div className="text-[13px]">
          {describeOperation(app.lastOperation)}
        </div>
        <div className="mt-0.5 text-muted-foreground text-xs">
          {app.lastOperation?.operator ?? ""}
        </div>
      </TableCell>
      <TableCell className={cn(TD, TABLE_LAST)}>
        <Link
          aria-label={`进入 ${app.name}`}
          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
          href={href}
        >
          <ChevronRightIcon aria-hidden="true" className="size-4" />
        </Link>
      </TableCell>
    </TableRow>
  );
}
