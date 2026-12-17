"use client";

import type { AppDetail } from "@repo/services/deploy";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui";

import { Tag } from "@/components/design/tag";

/** 要确认的一次升级或回滚 */
export type DeployRequest = {
  kind: "upgrade" | "rollback";
  /** 要去的 chart 版本 */
  toVersion: string;
  /** 回滚到某一次部署时给：values 也改回那一次的 */
  operation?: { id: string; revision: string };
};

type DeployConfirmDialogProps = {
  app: AppDetail;
  request: DeployRequest | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (request: DeployRequest) => void;
};

/** 这次部署会动到哪些服务：按集群里现在的服务列表说，读不到就照实说读不到 */
function describeImpact(app: AppDetail): string {
  const workloads = app.live?.workloads ?? [];
  if (workloads.length === 0) {
    return "现在读不到集群里的服务列表，部署后到「服务」里看结果";
  }
  const services = workloads
    .filter((item) => item.kind !== "CronJob")
    .map((item) => item.name);
  const cronJobs = workloads
    .filter((item) => item.kind === "CronJob")
    .map((item) => item.name);
  const parts: string[] = [];
  if (services.length > 0) {
    parts.push(`${services.join("、")} 会滚动重启`);
  }
  if (cronJobs.length > 0) {
    parts.push(`${cronJobs.join("、")} 下次执行时用新版本`);
  }
  return parts.join("，");
}

/** 升级和回滚共用的确认框：集群、版本、影响三行 */
export function DeployConfirmDialog({
  app,
  request,
  busy,
  onCancel,
  onConfirm,
}: DeployConfirmDialogProps) {
  const verb = request?.kind === "rollback" ? "回滚" : "升级";
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
      open={request !== null}
    >
      <DialogContent className="gap-0 p-6 sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-semibold text-lg">
            {verb} {app.name}？
          </DialogTitle>
          <DialogDescription className="sr-only">
            确认{verb}的集群、版本和影响
          </DialogDescription>
        </DialogHeader>
        <dl className="mt-4 grid grid-cols-[80px_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
          <dt className="text-muted-foreground">集群</dt>
          <dd>
            <Tag mono>{app.environmentId}</Tag>
          </dd>
          <dt className="text-muted-foreground">版本</dt>
          <dd>
            {app.chartVersion ?? "未部署"} →{" "}
            <span className="font-semibold">{request?.toVersion}</span>
          </dd>
          {request?.operation && (
            <>
              <dt className="text-muted-foreground">配置</dt>
              <dd>
                Helm values 也改回那一次部署（{request.operation.revision}
                ）时的内容
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">影响</dt>
          <dd>{describeImpact(app)}</dd>
        </dl>
        <DialogFooter className="mt-5">
          <Button className="rounded-lg" onClick={onCancel} variant="outline">
            取消
          </Button>
          <Button
            className="rounded-lg"
            data-dialog-primary=""
            disabled={busy || !request}
            onClick={() => request && onConfirm(request)}
          >
            {verb}到 {request?.toVersion}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
