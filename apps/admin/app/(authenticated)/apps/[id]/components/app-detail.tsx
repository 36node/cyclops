"use client";

import {
  compareChartVersion,
  versionGroup,
} from "@repo/agent-protocol/namespace";
import type {
  AppDetail,
  AppOperation,
  DeploymentTarget,
} from "@repo/services/deploy";
import {
  Button,
  cn,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@repo/ui";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";

import {
  PAGE_TITLE,
  TABS_LIST,
  TABS_TRIGGER,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import {
  APP_STATUS,
  appStatusLabel,
  describeOperation,
  formatTime,
  OPERATION_STATUS,
} from "@/features/apps";
import { deployAppAction, rollbackAppAction } from "@/features/apps/action";
import { AlertsPanel } from "./alerts-panel";
import { BlockedBanner } from "./blocked-banner";
import { ConfigPanel } from "./config-panel";
import {
  DeployConfirmDialog,
  type DeployRequest,
} from "./deploy-confirm-dialog";
import { LogsPanel } from "./logs-panel";
import { MonitorPanel } from "./monitor-panel";
import { ServicesPanel } from "./services-panel";
import { SettingsPanel } from "./settings-panel";
import {
  type AppAlertsState,
  useAppAlerts,
  useChartVersions,
  useRestarts24h,
} from "./use-app-data";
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

const BUTTON = "rounded-lg px-3.5";

type CardText = { value: string; note: string; warn?: boolean };

function SummaryCard({
  label,
  value,
  note,
  warn = false,
}: CardText & { label: string }) {
  return (
    <div className="min-w-0 rounded-[10px] border px-4 py-3.5">
      <div className="text-[13px] text-muted-foreground">{label}</div>
      {/* chart 版本可能是很长的指纹（0.0.0-input-<sha256>），截断，悬停看全 */}
      <div
        className="mt-1 truncate font-semibold text-lg leading-[26px]"
        title={value}
      >
        {value}
      </div>
      <div
        className={cn(
          "mt-0.5 text-xs",
          warn ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground"
        )}
      >
        {note}
      </div>
    </div>
  );
}

function summarizeVersion(app: AppDetail, versions: string[] | null): CardText {
  const value = app.chartVersion ?? "未部署";
  if (versions === null) {
    return { value, note: "正在读取版本列表…" };
  }
  if (versions.length === 0) {
    return { value, note: "没有读到版本列表" };
  }
  // 只和同组比：正式版本比正式版本，rc 比 rc，构建不比
  if (app.chartVersion && versionGroup(app.chartVersion) === null) {
    return { value, note: "构建版本，不和其他版本比新旧" };
  }
  const { latest, behind } = compareChartVersion(app.chartVersion, versions);
  if (!latest) {
    return { value, note: "列表里没有同组的版本可比" };
  }
  if (behind === 0) {
    return { value, note: "已经是最新版本" };
  }
  if (behind !== null && behind > 0) {
    return {
      value,
      note: `最新 ${latest}，落后 ${behind} 个版本`,
      warn: true,
    };
  }
  return { value, note: `最新 ${latest}` };
}

function summarizeServices(app: AppDetail, restarts: number | null): CardText {
  const workloads = app.live?.workloads ?? [];
  if (workloads.length === 0) {
    return { value: "—", note: "集群里还没有这个应用的服务" };
  }
  // 定时任务没被暂停就算就绪；其余的看实例够不够
  const ready = workloads.filter((item) =>
    item.kind === "CronJob" ? !item.suspended : item.ready >= item.desired
  ).length;
  const instances = workloads.reduce(
    (sum, item) => sum + item.instances.length,
    0
  );
  const restartNote =
    restarts === null ? "" : `，近 24 小时重启 ${restarts} 次`;
  return {
    value: `${ready} / ${workloads.length} 就绪`,
    note: `${instances} 个实例${restartNote}`,
  };
}

function summarizeAlerts({ alerts, error }: AppAlertsState): CardText {
  if (alerts === null) {
    return error
      ? { value: "—", note: "警报没查出来" }
      : { value: "—", note: "正在读取…" };
  }
  const alerting = alerts.filter((item) => item.status === "ALERTING").length;
  const pending = alerts.filter((item) => item.status === "PENDING").length;
  return {
    value: `${alerting} 条告警中`,
    note: `${pending} 条判定中`,
    warn: alerting > 0,
  };
}

function summarizeLast(last: AppOperation | null): CardText {
  if (!last) {
    return { value: "—", note: "创建后还没有部署过" };
  }
  return {
    value: describeOperation(last).split(" · ")[0] ?? "—",
    note: `${formatTime(last.createdAt)} · ${last.operator ?? "—"} · ${OPERATION_STATUS[last.status].label}`,
  };
}

function HeaderActions({
  current,
  needsInstall,
  latest,
  previous,
  busy,
  versionsHref,
  onRequest,
  onRedeploy,
}: {
  current: string | null;
  needsInstall: boolean;
  /** 同组里比当前新的最新版本；没有就不显示升级 */
  latest: string | undefined;
  /** 现在这次之前最近一次成功的部署，回滚的去处 */
  previous: AppOperation | undefined;
  busy: boolean;
  versionsHref: string;
  onRequest: (request: DeployRequest) => void;
  onRedeploy: () => void;
}) {
  if (!current || needsInstall) {
    return (
      <Button asChild className={BUTTON}>
        <Link href={versionsHref}>选择版本部署</Link>
      </Button>
    );
  }
  const rollbackTo = previous?.chartVersion;
  return (
    <div className="flex flex-wrap gap-2">
      {latest && latest !== current && (
        <Button
          className={BUTTON}
          disabled={busy}
          onClick={() => onRequest({ kind: "upgrade", toVersion: latest })}
        >
          升级到 {latest}
        </Button>
      )}
      <Button
        className={BUTTON}
        disabled={busy}
        onClick={onRedeploy}
        variant="outline"
      >
        重新部署
      </Button>
      <Button
        className={BUTTON}
        disabled={busy || !(previous && rollbackTo)}
        onClick={() =>
          previous &&
          rollbackTo &&
          onRequest({
            kind: "rollback",
            toVersion: rollbackTo,
            operation: { id: previous.id, revision: previous.revision },
          })
        }
        title={previous ? undefined : "之前没有成功的部署可以回滚"}
        variant="outline"
      >
        回滚
      </Button>
    </div>
  );
}

function Heading({ app }: { app: AppDetail }) {
  const status = APP_STATUS[app.status];
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className={PAGE_TITLE}>{app.name}</h1>
        <Tag tone={status.tone}>{appStatusLabel(app)}</Tag>
        <Link
          className="hover:opacity-80"
          href={`/clusters/${app.environmentId}`}
          title="集群与命名空间"
        >
          <Tag mono>
            {app.environmentId} / {app.namespace}
          </Tag>
        </Link>
      </div>
      <div className="mt-1.5 break-all text-[13px] text-muted-foreground">
        <span className="font-mono">{app.chartRef}</span>
        {app.repository && (
          <>
            {" "}
            · 由 <span className="font-mono">{app.repository}</span> 的 CI 部署
          </>
        )}
      </div>
      {app.statusNote && (
        <div className="mt-2 text-destructive text-sm">{app.statusNote}</div>
      )}
    </div>
  );
}

/** 成功的部署，新的在前：第一条是现在在跑的，第二条是回滚的去处 */
function succeededDeploys(operations: AppOperation[]): AppOperation[] {
  return operations.filter(
    (item) => item.action === "deploy" && item.status === "succeeded"
  );
}

export function AppDetailView({ app, operations, target }: AppDetailViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [request, setRequest] = useState<DeployRequest | null>(null);
  const tab = searchParams.get("tab") ?? "services";
  const setTab = (value: string) =>
    router.replace(`${pathname}?tab=${value}`, { scroll: false });
  const openLogs = (service: string, instance?: string) => {
    const query = new URLSearchParams({ tab: "logs", service });
    if (instance) {
      query.set("instance", instance);
    }
    router.replace(`${pathname}?${query.toString()}`, { scroll: false });
  };

  const busy = pending || app.status === "deploying";
  const versions = useChartVersions(app);
  const alerts = useAppAlerts(app.id);
  const restarts = useRestarts24h(app.id);
  const previous = succeededDeploys(operations)[1];
  const deployed =
    target !== null &&
    target.action === "deploy" &&
    target.status !== "pending";

  const redeploy = () =>
    startTransition(async () => {
      const result = await deployAppAction({ id: app.id });
      if (result.success) {
        toast.success("已下发重新部署");
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  // 升级、回滚确认之后下发，然后到「版本」里看这次操作
  const confirm = (confirmed: DeployRequest) =>
    startTransition(async () => {
      const result = confirmed.operation
        ? await rollbackAppAction({
            id: app.id,
            operationId: confirmed.operation.id,
          })
        : await deployAppAction({
            id: app.id,
            chartVersion: confirmed.toVersion,
          });
      setRequest(null);
      if (result.success) {
        const verb = confirmed.kind === "rollback" ? "回滚" : "升级";
        toast.success(`已下发${verb}到 ${confirmed.toVersion}`);
        setTab("versions");
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Heading app={app} />
        <HeaderActions
          busy={busy}
          current={app.chartVersion}
          latest={
            compareChartVersion(app.chartVersion, versions ?? []).upgrade ??
            undefined
          }
          needsInstall={
            app.status === "not-deployed" || app.status === "uninstalled"
          }
          onRedeploy={redeploy}
          onRequest={setRequest}
          previous={previous}
          versionsHref={`${pathname}?tab=versions`}
        />
      </div>

      <BlockedBanner app={app} />

      <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <SummaryCard label="当前版本" {...summarizeVersion(app, versions)} />
        <SummaryCard label="服务" {...summarizeServices(app, restarts)} />
        <SummaryCard label="警报" {...summarizeAlerts(alerts)} />
        <SummaryCard label="最近操作" {...summarizeLast(app.lastOperation)} />
      </div>

      <Tabs className="mt-6 gap-[18px]" onValueChange={setTab} value={tab}>
        <TabsList className={cn(TABS_LIST, "overflow-x-auto")}>
          {TABS.map(([value, label]) => (
            <TabsTrigger className={TABS_TRIGGER} key={value} value={value}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="services">
          <ServicesPanel app={app} deployed={deployed} onLogs={openLogs} />
        </TabsContent>
        <TabsContent value="monitor">
          <MonitorPanel appId={app.id} />
        </TabsContent>
        <TabsContent value="logs">
          <LogsPanel
            app={app}
            initialInstance={searchParams.get("instance")}
            initialService={searchParams.get("service")}
          />
        </TabsContent>
        <TabsContent value="alerts">
          <AlertsPanel {...alerts} />
        </TabsContent>
        <TabsContent value="config">
          <ConfigPanel app={app} />
        </TabsContent>
        <TabsContent value="versions">
          <VersionsPanel
            app={app}
            busy={busy}
            onRequest={setRequest}
            operations={operations}
            versions={versions}
          />
        </TabsContent>
        <TabsContent value="settings">
          <SettingsPanel app={app} busy={busy} />
        </TabsContent>
      </Tabs>

      <DeployConfirmDialog
        app={app}
        busy={busy}
        onCancel={() => setRequest(null)}
        onConfirm={confirm}
        request={request}
      />
    </>
  );
}
