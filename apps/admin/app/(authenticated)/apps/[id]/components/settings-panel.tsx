"use client";

import type { AppDetail } from "@repo/services/deploy";
import { Button, confirm, Input, toast } from "@repo/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState, useTransition } from "react";

import {
  deleteAppAction,
  uninstallAppAction,
  updateAppChartAction,
} from "@/features/apps/action";

type SettingsPanelProps = { app: AppDetail; busy: boolean };

function Row({
  label,
  children,
  note,
}: {
  label: string;
  children: ReactNode;
  note?: string;
}) {
  return (
    <div className="grid gap-1 py-2 sm:grid-cols-[10rem_1fr]">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="text-sm">
        <span className="break-all font-mono">{children}</span>
        {note && <span className="ml-2 text-muted-foreground">{note}</span>}
      </dd>
    </div>
  );
}

export function SettingsPanel({ app, busy }: SettingsPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [chartRef, setChartRef] = useState<string | null>(null);
  const installed = !(
    app.status === "not-deployed" || app.status === "uninstalled"
  );
  const disabled = busy || pending;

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

  return (
    <div className="space-y-6">
      <section className="rounded-lg border p-5">
        <h2 className="font-semibold">基本信息</h2>
        <dl className="mt-2 divide-y">
          <Row label="名称" note="创建时填写，可以和别的应用重名">
            {app.name}
          </Row>
          <Row label="应用 id" note="自动生成，不可修改">
            {app.id}
          </Row>
          <Row
            label="集群与命名空间"
            note="创建后不能更换。能用这个命名空间的账号都能看到并操作这个应用"
          >
            {app.environmentId} / {app.namespace}
          </Row>
          <Row
            label="Release 名"
            note="应用名加 id 后 6 位，集群里的资源都以它开头"
          >
            {app.release}
          </Row>
          <Row label="创建">
            {app.createdBy ?? "—"}，
            {new Date(app.createdAt).toLocaleString("zh-CN")}
          </Row>
        </dl>
      </section>

      <section className="rounded-lg border p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Chart</h2>
            <p className="mt-1 text-muted-foreground text-sm">
              这个应用部署的 helm chart，部署时在目标集群里拉取。
            </p>
          </div>
          {chartRef === null && (
            <Button onClick={() => setChartRef(app.chartRef)} variant="outline">
              修改
            </Button>
          )}
        </div>
        {chartRef === null ? (
          <dl className="mt-2 divide-y">
            <Row label="Chart 地址">{app.chartRef}</Row>
            <Row label="当前版本">{app.chartVersion ?? "未部署"}</Row>
          </dl>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <Input
              aria-label="Chart 地址"
              className="max-w-xl font-mono"
              onChange={(event) => setChartRef(event.target.value.trim())}
              value={chartRef}
            />
            <Button
              disabled={disabled}
              onClick={() =>
                run(
                  () => updateAppChartAction({ id: app.id, chartRef }),
                  "已保存，下次部署生效",
                  () => setChartRef(null)
                )
              }
            >
              保存
            </Button>
            <Button onClick={() => setChartRef(null)} variant="outline">
              取消
            </Button>
          </div>
        )}
        <p className="mt-3 text-muted-foreground text-sm">
          私有仓库的凭证按命名空间管理，见{" "}
          <Link className="underline" href="/secrets">
            凭证与 Secrets
          </Link>
          。
        </p>
      </section>

      <section className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-5">
        <div>
          <h2 className="font-semibold">卸载应用</h2>
          <p className="mt-1 text-muted-foreground text-sm">
            删除集群里这个应用的全部资源（数据卷按 chart
            的设置处理）。应用记录、操作记录和 Secrets 保留，可以重新部署。
          </p>
        </div>
        <Button
          disabled={disabled || !installed}
          onClick={async () => {
            const yes = await confirm({
              title: `卸载 ${app.name}？`,
              description: "集群里这个应用的资源会被删除。",
              confirmText: "卸载",
            });
            if (yes) {
              run(() => uninstallAppAction(app.id), "已下发卸载");
            }
          }}
          variant="destructive"
        >
          卸载
        </Button>
      </section>

      <section className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-5">
        <div>
          <h2 className="font-semibold">删除应用</h2>
          <p className="mt-1 text-muted-foreground text-sm">
            从应用管理里去掉这个应用。只有没部署或者已经卸载的应用能删。
          </p>
        </div>
        <Button
          disabled={disabled || installed}
          onClick={async () => {
            const yes = await confirm({
              title: `删除 ${app.name}？`,
              description: `应用 ${app.id} 的记录会被删除。`,
              confirmText: "删除",
            });
            if (yes) {
              run(
                () => deleteAppAction(app.id),
                "已删除",
                () => router.push("/apps")
              );
            }
          }}
          variant="outline"
        >
          删除
        </Button>
      </section>
    </div>
  );
}
