"use client";

import type { EnvironmentSummary } from "@repo/services/deploy";
import { Button, cn, toast } from "@repo/ui";
import Link from "next/link";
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
  return environment.online ? (
    <Tag tone="ok">在线</Tag>
  ) : (
    <Tag tone="bad">离线</Tag>
  );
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

/** 「接入」tab 展示集群的 agent 凭证，并提供旧应用历史入口。 */
export function AccessTab({
  environment,
}: {
  environment: EnvironmentSummary;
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
      <Link
        className="self-start text-[13px] text-muted-foreground underline hover:text-foreground"
        href={`/deploy/apps?env=${encodeURIComponent(environment.id)}`}
      >
        用 .cyclops/ 发布的应用（旧）
      </Link>
      <SecretDialog onClose={() => setSecret(null)} secret={secret} />
    </div>
  );
}
