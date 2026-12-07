"use client";

import type {
  DeploymentSummary,
  DeploymentTarget,
  TargetVariable,
} from "@repo/services/deploy";
import {
  Badge,
  Button,
  confirm,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@repo/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { createDeploymentAction } from "@/features/deploy/action";
import { describeState } from "../../../../state";
import { HistoryTable } from "./history-table";
import { SecretsPanel } from "./secrets-panel";
import { ServicesPanel } from "./services-panel";
import { VariablesForm } from "./variables-form";

type TargetDetailProps = {
  target: DeploymentTarget;
  history: DeploymentSummary[];
  variables: TargetVariable[];
  latestVersion: string | null;
  rollbackVersion: string | null;
};

export function TargetDetail({
  target,
  history,
  variables,
  latestVersion,
  rollbackVersion,
}: TargetDetailProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState("services");
  const ref = {
    appId: target.appId,
    environmentId: target.environmentId,
    profile: target.profile,
  };
  const state = describeState(target);
  const busy = pending || target.status === "pending";
  const deployed = target.action === "deploy" && target.status !== "pending";
  const upgradable =
    target.action === "deploy" &&
    latestVersion &&
    latestVersion !== target.version;

  const deploy = (
    action: "deploy" | "uninstall",
    version: string | undefined,
    done: string
  ) => {
    startTransition(async () => {
      const result = await createDeploymentAction({ ...ref, action, version });
      if (result.success) {
        toast.success(done);
        setTab("history");
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
        <div className="flex items-center gap-3">
          <Badge variant={state.variant}>{state.label}</Badge>
          <span className="text-sm">
            版本 <span className="font-medium">{target.version}</span>
          </span>
          {upgradable && (
            <span className="text-muted-foreground text-xs">
              最新 {latestVersion}
            </span>
          )}
          {target.error && (
            <span className="text-destructive text-xs">{target.error}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            disabled={busy || !latestVersion}
            onClick={() =>
              deploy(
                "deploy",
                latestVersion ?? undefined,
                upgradable ? "已下发升级" : "已下发部署"
              )
            }
            size="sm"
          >
            {upgradable ? "升级到最新" : "重新部署"}
          </Button>
          <Button
            disabled={busy || !rollbackVersion}
            onClick={async () => {
              const yes = await confirm({
                title: `回滚到 ${rollbackVersion}？`,
                description:
                  "会用这个版本重新部署，配置有变化的服务会滚动重启。",
                confirmText: "回滚",
              });
              if (yes) {
                deploy(
                  "deploy",
                  rollbackVersion ?? undefined,
                  `已下发回滚到 ${rollbackVersion}`
                );
              }
            }}
            size="sm"
            title={
              rollbackVersion
                ? `回滚到 ${rollbackVersion}`
                : "没有可回滚的上一个成功版本"
            }
            variant="outline"
          >
            回滚{rollbackVersion ? `到 ${rollbackVersion}` : ""}
          </Button>
          <Button
            disabled={busy || target.action === "uninstall"}
            onClick={async () => {
              const yes = await confirm({
                title: `卸载 ${target.appId}？`,
                description:
                  "会在集群里卸载这个应用的 helm release，它的服务全部停止。",
                confirmText: "卸载",
              });
              if (yes) {
                deploy("uninstall", target.version, "已下发卸载");
              }
            }}
            size="sm"
            variant="outline"
          >
            卸载
          </Button>
        </div>
      </div>

      <Tabs onValueChange={setTab} value={tab}>
        <TabsList>
          <TabsTrigger value="services">服务</TabsTrigger>
          <TabsTrigger value="variables">变量</TabsTrigger>
          <TabsTrigger value="secrets">Secret</TabsTrigger>
          <TabsTrigger value="history">操作记录</TabsTrigger>
        </TabsList>
        <TabsContent value="services">
          <ServicesPanel deployed={deployed} target={target} />
        </TabsContent>
        <TabsContent value="variables">
          <VariablesForm target={ref} variables={variables} />
        </TabsContent>
        <TabsContent value="secrets">
          <SecretsPanel target={ref} />
        </TabsContent>
        <TabsContent value="history">
          <HistoryTable history={history} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
