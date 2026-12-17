"use client";

import type { AppDetail } from "@repo/services/deploy";
import { Button, cn, confirm, Input, toast } from "@repo/ui";
import { useRouter } from "next/navigation";
import { type ReactNode, useState, useTransition } from "react";

import { FIELD } from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import {
  deleteAppAction,
  uninstallAppAction,
  updateAppChartAction,
} from "@/features/apps/action";

type SettingsPanelProps = { app: AppDetail; busy: boolean };

const CARD = "rounded-[10px] border p-4";
const TITLE = "font-semibold text-[15px]";
const INTRO = "mt-0.5 text-[13px] text-muted-foreground";
const SMALL = "h-[30px] rounded-lg px-2.5 text-[13px]";
const LIST = "mt-3.5 grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2.5";

function Row({
  label,
  children,
  note,
  mono = false,
}: {
  label: string;
  children: ReactNode;
  note?: ReactNode;
  mono?: boolean;
}) {
  return (
    <>
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="min-w-0 text-sm">
        <span className={cn("break-all", mono && "font-mono")}>{children}</span>
        {note && (
          <span className="ml-2 text-[13px] text-muted-foreground">{note}</span>
        )}
      </dd>
    </>
  );
}

function ChartCard({
  app,
  disabled,
  onSave,
}: {
  app: AppDetail;
  disabled: boolean;
  onSave: (chartRef: string, after: () => void) => void;
}) {
  const [chartRef, setChartRef] = useState<string | null>(null);

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className={TITLE}>Chart</h2>
          <p className={INTRO}>
            这个应用部署的 helm chart，部署时在目标集群里拉取。
          </p>
        </div>
        {chartRef === null && (
          <Button
            className={SMALL}
            onClick={() => setChartRef(app.chartRef)}
            variant="outline"
          >
            修改
          </Button>
        )}
      </div>
      {chartRef === null ? (
        <dl className={LIST}>
          <Row label="Chart 地址" mono>
            {app.chartRef}
          </Row>
          <Row label="当前版本">{app.chartVersion ?? "未部署"}</Row>
        </dl>
      ) : (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <Input
            aria-label="Chart 地址"
            className={cn(FIELD, "h-[34px] max-w-xl font-mono")}
            onChange={(event) => setChartRef(event.target.value.trim())}
            value={chartRef}
          />
          <Button
            className={cn(SMALL, "h-[34px]")}
            disabled={disabled}
            onClick={() => onSave(chartRef, () => setChartRef(null))}
          >
            保存
          </Button>
          <Button
            className={cn(SMALL, "h-[34px]")}
            onClick={() => setChartRef(null)}
            variant="outline"
          >
            取消
          </Button>
        </div>
      )}
    </section>
  );
}

function BasicsCard({ app }: { app: AppDetail }) {
  const created = new Date(app.createdAt).toLocaleString("zh-CN", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return (
    <section className={CARD}>
      <h2 className={TITLE}>基本信息</h2>
      <dl className={LIST}>
        <Row label="名称" note="在这个命名空间里唯一，CI 按它找到这个应用">
          {app.name}
        </Row>
        <Row
          label="集群与命名空间"
          note="创建后不能更换。能用这个命名空间的账号都能看到并操作这个应用"
        >
          <Tag mono>
            {app.environmentId} / {app.namespace}
          </Tag>
        </Row>
        <Row label="Release 名" mono note="集群里的资源都以它开头，创建后不变">
          {app.release}
        </Row>
        <Row label="创建">
          {app.createdBy ?? "—"}，{created}
        </Row>
      </dl>
    </section>
  );
}

export function SettingsPanel({ app, busy }: SettingsPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [deleteName, setDeleteName] = useState("");
  const installed = !(
    app.status === "not-deployed" || app.status === "uninstalled"
  );
  const disabled = busy || pending || app.deleting;

  const run = (
    action: () => Promise<{ success: boolean; error?: { message: string } }>,
    done: string,
    after?: () => void
  ) =>
    startTransition(async () => {
      const result = await action();
      if (result.success) {
        toast.success(done);
        after?.();
        router.refresh();
      } else {
        toast.error(result.error?.message ?? "操作失败");
      }
    });

  const uninstall = async () => {
    const yes = await confirm({
      title: `卸载 ${app.name}？`,
      description: "集群里这个应用的资源会被删除。",
      confirmText: "卸载",
    });
    if (yes) {
      run(() => uninstallAppAction(app.id), "已下发卸载");
    }
  };

  const remove = async () => {
    const yes = await confirm({
      title: `删除 ${app.name}？`,
      description: `${app.environmentId} / ${app.namespace} 里的 ${app.name} 将被卸载，并删除所属数据卷和 Secrets，数据可能不可恢复。清理失败会保留记录供重试。`,
      confirmText: "删除",
    });
    if (yes) {
      startTransition(async () => {
        const result = await deleteAppAction(app.id, deleteName);
        if (!result.success) {
          toast.error(result.error?.message ?? "删除失败");
          return;
        }
        if (result.data?.deleted) {
          toast.success("已删除");
          router.push("/apps");
        } else {
          toast.success("已下发清理，成功后自动删除应用记录");
          router.push("/apps");
        }
      });
    }
  };

  return (
    <div className="space-y-5">
      <BasicsCard app={app} />
      <ChartCard
        app={app}
        disabled={disabled}
        onSave={(chartRef, after) =>
          run(
            () => updateAppChartAction({ id: app.id, chartRef }),
            "已保存，下次部署生效",
            after
          )
        }
      />

      <section
        className={cn(
          CARD,
          "flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-900"
        )}
      >
        <div>
          <h2 className={TITLE}>卸载应用</h2>
          <p className={INTRO}>
            删除集群里这个应用的全部资源（数据卷按 chart
            的设置处理）。应用记录、操作记录和 Secrets 保留，可以重新部署。
          </p>
        </div>
        <Button
          className={cn(
            SMALL,
            "border-red-200 text-red-700 hover:text-red-700 dark:border-red-900 dark:text-red-400 dark:hover:text-red-400"
          )}
          disabled={disabled || !installed}
          onClick={uninstall}
          variant="outline"
        >
          卸载
        </Button>
      </section>

      <section
        className={cn(
          CARD,
          "flex flex-wrap items-center justify-between gap-3"
        )}
      >
        <div>
          <h2 className={TITLE}>删除应用</h2>
          {app.deleting && (
            <p className={INTRO}>
              {app.deletionError ??
                (app.cleanupFinished
                  ? "集群清理完成，正在移除记录"
                  : "正在清理集群资源，完成后自动删除记录")}
            </p>
          )}
          <Input
            aria-label="输入应用名确认删除"
            onChange={(event) => setDeleteName(event.target.value)}
            placeholder={app.name}
            value={deleteName}
          />
          <p className={INTRO}>
            删除应用及所属数据卷和
            Secrets，数据可能不可恢复。输入应用名确认；清理失败可重试。
          </p>
        </div>
        <Button
          className={SMALL}
          disabled={pending || busy || deleteName !== app.name}
          onClick={remove}
          variant="outline"
        >
          删除
        </Button>
      </section>
    </div>
  );
}
