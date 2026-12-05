"use client";

import type {
  AppDetail,
  AppOperation,
  DeploymentTarget,
} from "@repo/services/deploy";
import {
  Badge,
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@repo/ui";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { ServicesPanel } from "@/app/(authenticated)/deploy/apps/[appId]/[environmentId]/[profile]/components/services-panel";
import {
  APP_STATUS,
  describeOperation,
  OPERATION_STATUS,
} from "@/features/apps";
import { chartVersionsAction, deployAppAction } from "@/features/apps/action";
import { AlertsPanel } from "./alerts-panel";
import { ConfigPanel } from "./config-panel";
import { LogsPanel } from "./logs-panel";
import { MonitorPanel } from "./monitor-panel";
import { SettingsPanel } from "./settings-panel";
import { VersionsPanel } from "./versions-panel";

type AppDetailViewProps = {
  app: AppDetail;
  operations: AppOperation[];
  target: DeploymentTarget | null;
};

const TABS = [
  ["services", "服务"],
  ["monitor", "监控"],
  ["logs", "日志"],
  ["alerts", "警报"],
  ["config", "配置"],
  ["versions", "版本"],
  ["settings", "设置"],
] as const;

function SummaryCard({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <div className="rounded-lg border p-4">
      <div className="text-muted-foreground text-sm">{label}</div>
      <div className="mt-1 font-semibold text-lg">{value}</div>
      <div className="mt-1 text-muted-foreground text-xs">{note}</div>
    </div>
  );
}

function summarizeServices(app: AppDetail) {
  const workloads = app.live?.workloads ?? [];
  const services = workloads.filter((item) => item.kind !== "CronJob");
  const ready = services.filter((item) => item.ready >= item.desired).length;
  // 定时任务跑完留下的 Pod 不算实例
  const instances = services.reduce(
    (sum, item) => sum + item.instances.length,
    0
  );
  return {
    value: workloads.length === 0 ? "—" : `${ready} / ${services.length} 就绪`,
    note:
      workloads.length === 0
        ? "集群里还没有这个应用的服务"
        : `${instances} 个实例，${workloads.length - services.length} 个定时任务`,
  };
}

function versionNote(app: AppDetail, versions: string[] | null): string {
  if (versions === null) {
    return "正在读取版本列表…";
  }
  const latest = versions[0];
  if (!latest) {
    return "没有读到版本列表";
  }
  if (!app.chartVersion) {
    return `最新 ${latest}`;
  }
  const behind = versions.indexOf(app.chartVersion);
  if (behind === 0) {
    return "已经是最新版本";
  }
  return behind > 0
    ? `最新 ${latest}，落后 ${behind} 个版本`
    : `最新 ${latest}`;
}

function HeaderActions({
  current,
  latest,
  busy,
  versionsHref,
  onDeploy,
}: {
  current: string | null;
  latest: string | undefined;
  busy: boolean;
  versionsHref: string;
  onDeploy: (chartVersion: string | undefined, done: string) => void;
}) {
  if (!current) {
    return (
      <Button asChild>
        <Link href={versionsHref}>选择版本部署</Link>
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {latest && latest !== current && (
        <Button
          disabled={busy}
          onClick={() => onDeploy(latest, `已下发升级到 ${latest}`)}
        >
          升级到 {latest}
        </Button>
      )}
      <Button
        disabled={busy}
        onClick={() => onDeploy(undefined, "已下发重新部署")}
        variant="outline"
      >
        重新部署
      </Button>
    </div>
  );
}

export function AppDetailView({ app, operations, target }: AppDetailViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const tab = searchParams.get("tab") ?? "services";
  const setTab = (value: string) =>
    router.replace(`${pathname}?tab=${value}`, { scroll: false });

  const status = APP_STATUS[app.status];
  const busy = pending || app.status === "deploying";
  // 版本列表要经集群的 agent 去问仓库，慢而且可能读不到：页面先出来，列表在浏览器里再取
  const [versions, setVersions] = useState<string[] | null>(null);
  const { environmentId, namespace, chartRef } = app;
  useEffect(() => {
    let stale = false;
    setVersions(null);
    chartVersionsAction({ environmentId, namespace, chartRef }).then(
      (result) => {
        if (!stale) {
          setVersions(result.success ? result.data : []);
        }
      }
    );
    return () => {
      stale = true;
    };
  }, [environmentId, namespace, chartRef]);
  const latest = versions?.[0];
  const last = app.lastOperation;
  const services = summarizeServices(app);
  const deployed =
    target !== null &&
    target.action === "deploy" &&
    target.status !== "pending";

  const deploy = (chartVersion: string | undefined, done: string) =>
    startTransition(async () => {
      const result = await deployAppAction({ id: app.id, chartVersion });
      if (result.success) {
        toast.success(done);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-semibold text-xl leading-8">{app.name}</h1>
            <Badge variant={status.variant}>{status.label}</Badge>
            <Badge className="font-mono" variant="secondary">
              {app.environmentId} / {app.namespace}
            </Badge>
          </div>
          <div className="mt-1 break-all font-mono text-muted-foreground text-xs">
            {app.id} · {app.chartRef}
          </div>
          {app.statusNote && (
            <div className="mt-2 text-destructive text-sm">
              {app.statusNote}
            </div>
          )}
        </div>
        <HeaderActions
          busy={busy}
          current={app.chartVersion}
          latest={latest}
          onDeploy={deploy}
          versionsHref={`${pathname}?tab=versions`}
        />
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          label="当前版本"
          note={versionNote(app, versions)}
          value={app.chartVersion ?? "未部署"}
        />
        <SummaryCard label="服务" note={services.note} value={services.value} />
        <SummaryCard
          label="集群"
          note={
            app.liveAt
              ? `状态更新于 ${new Date(app.liveAt).toLocaleTimeString("zh-CN")}`
              : "还没有收到这个应用的状态"
          }
          value={app.environmentId}
        />
        <SummaryCard
          label="最近操作"
          note={
            last
              ? `${last.operator ?? "—"} · ${OPERATION_STATUS[last.status].label}`
              : "创建后还没有部署过"
          }
          value={last ? (describeOperation(last).split(" · ")[0] ?? "—") : "—"}
        />
      </div>

      <Tabs className="mt-6" onValueChange={setTab} value={tab}>
        <TabsList>
          {TABS.map(([value, label]) => (
            <TabsTrigger key={value} value={value}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="services">
          {target ? (
            <ServicesPanel deployed={deployed} target={target} />
          ) : (
            <div className="rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
              这个应用还没有部署。到「版本」里选一个 chart 版本部署。
            </div>
          )}
        </TabsContent>
        <TabsContent value="monitor">
          <MonitorPanel appId={app.id} />
        </TabsContent>
        <TabsContent value="logs">
          <LogsPanel app={app} />
        </TabsContent>
        <TabsContent value="alerts">
          <AlertsPanel appId={app.id} />
        </TabsContent>
        <TabsContent value="config">
          <ConfigPanel app={app} />
        </TabsContent>
        <TabsContent value="versions">
          <VersionsPanel
            app={app}
            busy={busy}
            operations={operations}
            versions={versions}
          />
        </TabsContent>
        <TabsContent value="settings">
          <SettingsPanel app={app} busy={busy} />
        </TabsContent>
      </Tabs>
    </>
  );
}
