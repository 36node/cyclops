"use client";

import type { EnvironmentSummary } from "@repo/services/deploy";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  toast,
} from "@repo/ui";
import { useState } from "react";

import { Tag } from "@/components/design/tag";
import {
  BTN_DANGER,
  BTN_SM,
  CARD,
  credentialSecret,
  LocalTime,
  SECTION_TITLE,
  type Secret,
  SecretDialog,
  useRun,
} from "@/features/clusters";
import {
  deleteEnvironmentAction,
  revokeEnvironmentAction,
  rotateEnvironmentAction,
} from "@/features/deploy/action";

type Run = ReturnType<typeof useRun>["run"];

type SectionProps = {
  pending: boolean;
  run: Run;
  showSecret: (secret: Secret) => void;
};

function AgentStatus({ environment }: { environment: EnvironmentSummary }) {
  if (environment.revoked) {
    return <Tag tone="bad">已吊销</Tag>;
  }
  return environment.online ? <Tag tone="ok">在线</Tag> : <Tag>离线</Tag>;
}

function Fingerprint({ value }: { value: string | null }) {
  if (!value) {
    return (
      <span className="text-[13px] text-muted-foreground">
        agent 还没有上报公钥，不能给这个集群录入 Secret
      </span>
    );
  }
  return (
    <>
      <span className="font-mono" title={value}>
        {value.slice(0, 16)}…
      </span>{" "}
      <span className="text-[13px] text-muted-foreground">
        接入时和集群里 agent 打印的指纹核对
      </span>
    </>
  );
}

/** 「agent 与凭证」卡片：这个集群的 agent 状态，重新签发、吊销凭证 */
function AgentCard({
  environment,
  pending,
  run,
  showSecret,
}: SectionProps & { environment: EnvironmentSummary }) {
  return (
    <section className={cn(CARD, "p-4")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={SECTION_TITLE}>agent 与凭证</h2>
        <div className="flex gap-2">
          <Button
            className={BTN_SM}
            disabled={pending}
            onClick={() =>
              run(
                () => rotateEnvironmentAction(environment.id),
                (credential) => showSecret(credentialSecret(credential))
              )
            }
            size="sm"
            variant="outline"
          >
            重新签发凭证
          </Button>
          <Button
            className={cn(
              BTN_SM,
              BTN_DANGER,
              "border-red-200 dark:border-red-900"
            )}
            disabled={pending || environment.revoked}
            onClick={() =>
              run(
                () => revokeEnvironmentAction(environment.id),
                () => toast.success(`已吊销 ${environment.id}`)
              )
            }
            size="sm"
            variant="outline"
          >
            吊销
          </Button>
        </div>
      </div>
      <dl className="mt-3.5 grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
        <dt className="text-muted-foreground">agent 状态</dt>
        <dd>
          <AgentStatus environment={environment} />
        </dd>
        <dt className="text-muted-foreground">agent 版本</dt>
        <dd>{environment.agentVersion ?? "—"}</dd>
        <dt className="text-muted-foreground">最后心跳</dt>
        <dd>
          <LocalTime format="full" value={environment.lastSeenAt} />
        </dd>
        <dt className="text-muted-foreground">凭证签发时间</dt>
        <dd>
          <LocalTime format="full" value={environment.credentialIssuedAt} />
        </dd>
        <dt className="text-muted-foreground">公钥指纹</dt>
        <dd>
          <Fingerprint value={environment.publicKeyFingerprint} />
        </dd>
      </dl>
    </section>
  );
}

function DeleteCluster({
  id,
  blocker,
  pending,
  run,
}: {
  id: string;
  blocker: string | null;
  pending: boolean;
  run: Run;
}) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const disabled = pending || !!blocker;
  return (
    <section
      className={cn(
        CARD,
        "flex flex-wrap items-center justify-between gap-3 border-red-200 p-4 dark:border-red-900"
      )}
    >
      <div>
        <h2 className={SECTION_TITLE}>删除集群</h2>
        <p
          className="mt-1 text-muted-foreground text-sm"
          id="cluster-delete-hint"
        >
          {blocker ??
            "移除 Cyclops 中的登记并停用凭证。Kubernetes 集群及其中的资源不受影响。"}
        </p>
      </div>
      <Dialog
        onOpenChange={(next) => {
          if (!pending) {
            setConfirmation("");
            setOpen(next);
          }
        }}
        open={open}
      >
        <DialogTrigger asChild>
          <Button
            aria-describedby="cluster-delete-hint"
            className={cn(BTN_SM, !disabled && BTN_DANGER)}
            disabled={disabled}
            size="sm"
            variant="outline"
          >
            删除集群
          </Button>
        </DialogTrigger>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!disabled && confirmation === id) {
                run(
                  () => deleteEnvironmentAction({ id, confirmation }),
                  () => setOpen(false)
                );
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>删除集群登记？</DialogTitle>
              <DialogDescription>
                删除后，agent 凭证失效，集群 ID 不能再次登记。此操作不会卸载
                agent 或删除 Kubernetes 资源。
              </DialogDescription>
            </DialogHeader>
            <div
              className="flex flex-wrap items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm"
              id="cluster-delete-target"
            >
              <span className="text-muted-foreground">当前集群 ID</span>
              <code className="select-all break-all font-mono font-semibold">
                {id}
              </code>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="cluster-delete-id">
                输入上方集群 ID 确认删除
              </Label>
              <Input
                aria-describedby="cluster-delete-target"
                autoCapitalize="none"
                autoComplete="off"
                className="font-mono"
                disabled={disabled}
                id="cluster-delete-id"
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder={`请输入 ${id}`}
                spellCheck={false}
                value={confirmation}
              />
              {blocker && (
                <p className="text-destructive text-sm" role="alert">
                  {blocker}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                disabled={pending}
                onClick={() => {
                  setOpen(false);
                  setConfirmation("");
                }}
                type="button"
                variant="outline"
              >
                取消
              </Button>
              <Button
                disabled={disabled || confirmation !== id}
                type="submit"
                variant="destructive"
              >
                {pending ? "删除中…" : "确认删除"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** 「接入」tab 展示集群的 agent 凭证，并提供旧应用历史入口。 */
export function AccessTab({
  environment,
  deletionBlocker,
}: {
  environment: EnvironmentSummary;
  deletionBlocker: string | null;
}) {
  const { pending, run } = useRun();
  // 密钥只显示一次：页面刷新（router.refresh）时保留弹窗状态
  const [secret, setSecret] = useState<Secret | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <AgentCard
        environment={environment}
        pending={pending}
        run={run}
        showSecret={setSecret}
      />
      <section className={cn(CARD, "p-4")}>
        <h2 className={SECTION_TITLE}>这份凭证能做什么</h2>
        <p className="mt-2 text-muted-foreground text-sm leading-[22px]">
          每个集群一个 agent、一份凭证。agent
          只能收发自己集群的指令，重新签发后旧凭证立即失效，需要在集群里更新
          agent 的配置。
        </p>
      </section>
      <DeleteCluster
        blocker={deletionBlocker}
        id={environment.id}
        key={environment.id}
        pending={pending}
        run={run}
      />
      <SecretDialog onClose={() => setSecret(null)} secret={secret} />
    </div>
  );
}
