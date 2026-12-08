"use client";

import type {
  AppDetail,
  AppOperation,
  DeploymentDetail,
} from "@repo/services/deploy";
import { Button, cn, Input, toast } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { OutputDialog } from "@/app/(authenticated)/deploy/apps/[appId]/[environmentId]/[profile]/components/output-dialog";
import {
  FIELD,
  TABLE_FIRST,
  TABLE_LAST,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { formatTime, OPERATION_STATUS } from "@/features/apps";
import { deployAppAction } from "@/features/apps/action";
import { getDeploymentAction } from "@/features/deploy/action";
import type { DeployRequest } from "./deploy-confirm-dialog";

type VersionsPanelProps = {
  app: AppDetail;
  operations: AppOperation[];
  /** null：还在读 */
  versions: string[] | null;
  busy: boolean;
  /** 升级、回滚先确认 */
  onRequest: (request: DeployRequest) => void;
};

/** 版本表里一行该做什么：列表是新的在前，排在当前版本后面的就是更旧的 */
type RowAction = "redeploy" | "upgrade" | "deploy" | "rollback";

const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,127}$/;
const SMALL = "h-[30px] rounded-lg px-2.5 text-[13px]";
const ROW_LABELS: Record<RowAction, string> = {
  redeploy: "重新部署",
  upgrade: "升级",
  deploy: "部署这个版本",
  rollback: "回滚到这个版本",
};

function rowAction(
  index: number,
  currentIndex: number,
  hasCurrent: boolean
): RowAction {
  if (index === currentIndex) {
    return "redeploy";
  }
  if (currentIndex >= 0 && index > currentIndex) {
    return "rollback";
  }
  // 还没部署过的应用没有「升级」可言
  return index === 0 && hasCurrent ? "upgrade" : "deploy";
}

/** 上一个成功部署过、又不是现在这个的版本 */
function previousVersion(
  app: AppDetail,
  operations: AppOperation[]
): string | null {
  const earlier = operations.find(
    (item) =>
      item.action === "deploy" &&
      item.status === "succeeded" &&
      item.chartVersion !== null &&
      item.chartVersion !== app.chartVersion
  );
  return earlier?.chartVersion ?? null;
}

function versionsIntro(loaded: string[] | null): string {
  if (loaded === null) {
    return "正在经集群读取版本列表…也可以直接填版本号。";
  }
  return loaded.length > 0
    ? "从 chart 仓库读到的版本，这个应用可以部署其中任何一个。部署用的是「配置」里当前保存的 values。"
    : "没有读到这个 chart 的版本列表（集群不在线，或者仓库需要的凭证还没在「凭证与 Secrets」里加），直接填要部署的版本号。";
}

function VersionRow({
  version,
  action,
  latest,
  current,
  note,
  disabled,
  onAct,
}: {
  version: string;
  action: RowAction;
  latest: boolean;
  current: boolean;
  note: string;
  disabled: boolean;
  onAct: () => void;
}) {
  return (
    <TableRow
      className={cn(TABLE_ROW, current && "bg-neutral-50 dark:bg-neutral-900")}
    >
      <TableCell className={cn(TD, TABLE_FIRST)}>
        <span className="font-semibold">{version}</span>{" "}
        {latest && <Tag>最新</Tag>} {current && <Tag tone="ok">当前</Tag>}
      </TableCell>
      <TableCell className={cn(TD, "text-muted-foreground")}>{note}</TableCell>
      <TableCell className={cn(TD, TABLE_LAST)}>
        <Button
          className={SMALL}
          disabled={disabled}
          onClick={onAct}
          variant={action === "upgrade" ? "default" : "outline"}
        >
          {ROW_LABELS[action]}
        </Button>
      </TableCell>
    </TableRow>
  );
}

const SHORT_SHA = 7;
const MAX_CHANGES = 6;

const showValue = (value: unknown) =>
  value === undefined ? "（无）" : JSON.stringify(value);

/** CI 这次改了 values 里的哪些键 */
function ChangeList({ changes }: { changes: AppOperation["changes"] }) {
  if (changes.length === 0) {
    return null;
  }
  return (
    <ul className="mt-1.5 space-y-0.5 text-muted-foreground text-xs">
      {changes.slice(0, MAX_CHANGES).map((change) => (
        <li className="break-all" key={change.path}>
          <span className="font-mono">{change.path}</span>：
          {showValue(change.from)} → {showValue(change.to)}
          {change.overridden && (
            <span className="text-amber-700 dark:text-amber-400">
              （覆盖了界面上的修改）
            </span>
          )}
        </li>
      ))}
      {changes.length > MAX_CHANGES && (
        <li>还有 {changes.length - MAX_CHANGES} 项</li>
      )}
    </ul>
  );
}

function SourceLink({
  source,
}: {
  source: NonNullable<AppOperation["source"]>;
}) {
  const label = `${source.repository}${source.sha ? `@${source.sha.slice(0, SHORT_SHA)}` : ""}`;
  return (
    <div className="mt-0.5 break-all font-mono text-muted-foreground text-xs">
      {source.runUrl ? (
        <a
          className="hover:underline"
          href={source.runUrl}
          rel="noreferrer"
          target="_blank"
        >
          {label}
        </a>
      ) : (
        label
      )}
    </div>
  );
}

function OperationRow({
  item,
  onLogs,
}: {
  item: AppOperation;
  onLogs: () => void;
}) {
  const status = OPERATION_STATUS[item.status];
  return (
    <TableRow className={TABLE_ROW}>
      <TableCell className={cn(TD, TABLE_FIRST)}>
        {formatTime(item.createdAt)}
      </TableCell>
      <TableCell className={TD}>
        {item.action === "deploy" ? "部署" : "卸载"}
      </TableCell>
      <TableCell className={TD}>
        <div
          className="max-w-[180px] truncate"
          title={item.chartVersion ?? undefined}
        >
          {item.chartVersion ?? "—"}
        </div>
      </TableCell>
      <TableCell className={cn(TD, "max-w-md whitespace-normal")}>
        <Tag tone={status.tone}>{status.label}</Tag>{" "}
        {item.error && (
          <span className="text-red-800 text-xs dark:text-red-300">
            {item.error}
          </span>
        )}
        <ChangeList changes={item.changes} />
      </TableCell>
      <TableCell className={TD}>
        {item.operator ?? "—"}
        {item.source && <SourceLink source={item.source} />}
      </TableCell>
      <TableCell className={cn(TD, TABLE_LAST)}>
        <Button className={SMALL} onClick={onLogs} variant="ghost">
          查看
        </Button>
      </TableCell>
    </TableRow>
  );
}

/** 一次操作的执行日志；进行中的会一直变，所以定时重新取 */
function useOperationLogs(operationId: string | null) {
  const [detail, setDetail] = useState<DeploymentDetail | null>(null);
  useEffect(() => {
    if (!operationId) {
      setDetail(null);
      return;
    }
    let stopped = false;
    const load = async () => {
      const result = await getDeploymentAction(operationId);
      if (!stopped && result.success) {
        setDetail(result.data);
      }
    };
    load();
    const timer = setInterval(load, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [operationId]);
  return detail;
}

function OperationsCard({
  app,
  operations,
  onLogs,
}: {
  app: AppDetail;
  operations: AppOperation[];
  onLogs: (id: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-[10px] border">
      <div className="p-4">
        <h2 className="font-semibold text-[15px]">操作记录</h2>
      </div>
      <Table className="min-w-[720px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(TH, TABLE_FIRST)}>时间</TableHead>
            <TableHead className={TH}>操作</TableHead>
            <TableHead className={TH}>版本</TableHead>
            <TableHead className={TH}>结果</TableHead>
            <TableHead className={TH}>操作人</TableHead>
            <TableHead className={cn(TH, TABLE_LAST)}>执行日志</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {operations.map((item) => (
            <OperationRow
              item={item}
              key={item.id}
              onLogs={() => onLogs(item.id)}
            />
          ))}
          {/* 创建不是一次下发，没有执行日志；按应用的创建时间和创建人补这一行 */}
          <TableRow className={TABLE_ROW}>
            <TableCell className={cn(TD, TABLE_FIRST)}>
              {formatTime(app.createdAt)}
            </TableCell>
            <TableCell className={TD}>创建应用</TableCell>
            <TableCell className={cn(TD, "text-muted-foreground")}>—</TableCell>
            <TableCell className={TD}>
              <Tag tone="ok">成功</Tag>
            </TableCell>
            <TableCell className={TD}>{app.createdBy ?? "—"}</TableCell>
            <TableCell className={cn(TD, TABLE_LAST)} />
          </TableRow>
        </TableBody>
      </Table>
    </section>
  );
}

export function VersionsPanel({
  app,
  operations,
  versions: loaded,
  busy,
  onRequest,
}: VersionsPanelProps) {
  const versions = loaded ?? [];
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [manual, setManual] = useState("");
  const [logsOf, setLogsOf] = useState<string | null>(null);
  const detail = useOperationLogs(logsOf);
  const disabled = busy || pending;
  const currentIndex = app.chartVersion
    ? versions.indexOf(app.chartVersion)
    : -1;
  const previous = previousVersion(app, operations);

  const deploy = (chartVersion: string) =>
    startTransition(async () => {
      const result = await deployAppAction({ id: app.id, chartVersion });
      if (result.success) {
        toast.success(`已下发部署 ${chartVersion}`);
        setLogsOf(result.data.id);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  const act = (action: RowAction, version: string) => {
    if (action === "upgrade") {
      onRequest({ kind: "upgrade", toVersion: version });
    } else if (action === "rollback") {
      onRequest({ kind: "rollback", toVersion: version });
    } else {
      deploy(version);
    }
  };

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-[10px] border">
        <div className="p-4">
          <h2 className="font-semibold text-[15px]">可用版本</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {versionsIntro(loaded)}
          </p>
        </div>
        {versions.length > 0 && (
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={cn(TH, TABLE_FIRST)}>版本</TableHead>
                <TableHead className={TH}>说明</TableHead>
                <TableHead className={cn(TH, TABLE_LAST)}>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((version, index) => {
                const action = rowAction(
                  index,
                  currentIndex,
                  app.chartVersion !== null
                );
                return (
                  <VersionRow
                    action={action}
                    current={version === app.chartVersion}
                    disabled={disabled}
                    key={version}
                    latest={index === 0}
                    note={version === previous ? "上一个成功部署的版本" : ""}
                    onAct={() => act(action, version)}
                    version={version}
                  />
                );
              })}
            </TableBody>
          </Table>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          <Input
            aria-label="chart 版本号"
            className={cn(FIELD, "h-[34px] max-w-56 font-mono")}
            onChange={(event) => setManual(event.target.value.trim())}
            placeholder="版本号，如 1.4.2"
            value={manual}
          />
          <Button
            className={cn(SMALL, "h-[34px]")}
            disabled={disabled || !VERSION_PATTERN.test(manual)}
            onClick={() => deploy(manual)}
            variant="outline"
          >
            部署这个版本
          </Button>
        </div>
      </section>

      <OperationsCard app={app} onLogs={setLogsOf} operations={operations} />

      <OutputDialog
        description={
          detail
            ? `${detail.action === "deploy" ? "部署" : "卸载"} ${app.name}：${OPERATION_STATUS[detail.status].label}`
            : "加载中…"
        }
        onClose={() => setLogsOf(null)}
        open={!!logsOf}
        text={
          (detail?.logs.join("\n") || "（还没有输出）") +
          (detail?.error ? `\n\n错误：${detail.error}` : "")
        }
        title="执行日志"
      />
    </div>
  );
}
