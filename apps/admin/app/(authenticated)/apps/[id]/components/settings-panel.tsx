"use client";

import type { AppDetail } from "@repo/services/deploy";
import { Button, cn, confirm, Input, toast } from "@repo/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState, useTransition } from "react";

import { FIELD } from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import {
  deleteAppAction,
  unbindAppRepositoryAction,
  uninstallAppAction,
  updateAppChartAction,
} from "@/features/apps/action";
import { getNamespaceSecretsAction } from "@/features/secrets/action";

type SettingsPanelProps = { app: AppDetail; busy: boolean };

/** chart 所在仓库在这个命名空间里有没有凭证 */
type RegistryState =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "none"; online: boolean }
  | { state: "found"; host: string; set: boolean | null };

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

const SECRETS_LINK = (
  <Link className="text-foreground underline" href="/secrets">
    仓库凭证
  </Link>
);

function useRegistryState(app: AppDetail): RegistryState {
  const [registry, setRegistry] = useState<RegistryState>({ state: "loading" });
  const { id, environmentId, namespace, chartRef } = app;
  // biome-ignore lint/correctness/useExhaustiveDependencies: chart 地址改了要重新查
  useEffect(() => {
    let stale = false;
    setRegistry({ state: "loading" });
    getNamespaceSecretsAction({ environmentId, namespace }).then((result) => {
      if (stale) {
        return;
      }
      if (!result.success) {
        setRegistry({ state: "error", message: result.error.message });
        return;
      }
      // 凭证按仓库地址登记，services 已经算好了每条凭证被哪些应用的 chart 用到
      const entry = result.data.registry.find((item) =>
        item.usedBy.some((user) => user.id === id)
      );
      setRegistry(
        entry
          ? { state: "found", host: entry.host, set: entry.set }
          : { state: "none", online: result.data.online }
      );
    });
    return () => {
      stale = true;
    };
  }, [id, environmentId, namespace, chartRef]);
  return registry;
}

function foundRegistryText(
  host: string,
  set: boolean | null
): { value: string; note: ReactNode } {
  if (set === null) {
    return {
      value: "状态未知",
      note: (
        <>
          登记过 {host} 的凭证，但集群不在线，查不到它还在不在。在{" "}
          {SECRETS_LINK} 里管理
        </>
      ),
    };
  }
  if (set) {
    return {
      value: "已配置",
      note: (
        <>
          这个命名空间已同步 {host} 的默认凭证，拉取 chart 时会用。由归属账号在{" "}
          {SECRETS_LINK} 里管理
        </>
      ),
    };
  }
  return {
    value: "集群里没有",
    note: (
      <>
        集群里没有 {host} 的默认凭证。请由命名空间归属账号在 {SECRETS_LINK}{" "}
        里检查凭证和同步状态
      </>
    ),
  };
}

function registryText(registry: RegistryState): {
  value: string;
  note: ReactNode;
} {
  switch (registry.state) {
    case "loading":
      return { value: "读取中…", note: null };
    case "error":
      return { value: "没查出来", note: registry.message };
    case "found":
      return foundRegistryText(registry.host, registry.set);
    default:
      if (!registry.online) {
        return {
          value: "状态未知",
          note: (
            <>
              集群不在线，查不到这个命名空间里有没有这个仓库的凭证。凭证在{" "}
              {SECRETS_LINK} 里管理
            </>
          ),
        };
      }
      return {
        value: "未配置",
        note: (
          <>
            这个命名空间尚未同步此仓库的默认凭证，公开仓库无需配置。私有仓库凭证由命名空间归属账号在{" "}
            {SECRETS_LINK} 里添加，再自动同步到其名下的命名空间
          </>
        ),
      };
  }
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
  const registry = registryText(useRegistryState(app));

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
          <Row label="仓库凭证" note={registry.note}>
            {registry.value}
          </Row>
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

  const unbind = async () => {
    const yes = await confirm({
      title: `解除 ${app.repository} 的绑定？`,
      description:
        "之后任何代码库的 CI 用这个名称部署都会被拦下，直到有人在这里允许。",
      confirmText: "解除绑定",
    });
    if (yes) {
      run(() => unbindAppRepositoryAction(app.id), "已解除绑定");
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
          "flex flex-wrap items-center justify-between gap-3"
        )}
      >
        <div>
          <h2 className={TITLE}>代码库</h2>
          <p className={INTRO}>
            {app.repository ? (
              <>
                只有 <span className="font-mono">{app.repository}</span> 的 CI
                能用这个名称更新并部署这个应用，别的代码库会被拦下。
              </>
            ) : (
              "还没有绑定代码库：任何代码库的 CI 用这个名称部署都会被拦下，第一次被拦下时可以在页面顶部选择允许。"
            )}
          </p>
        </div>
        {app.repository && (
          <Button
            className={SMALL}
            disabled={disabled}
            onClick={unbind}
            variant="outline"
          >
            解除绑定
          </Button>
        )}
      </section>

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
