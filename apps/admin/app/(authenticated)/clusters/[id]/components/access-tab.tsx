"use client";

import type {
  AppTokenSummary,
  EnvironmentSummary,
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
import Link from "next/link";
import { useState } from "react";

import {
  FIELD,
  TABLE_FIRST,
  TABLE_LAST,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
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
  issueAppTokenAction,
  revokeAppTokenAction,
  revokeEnvironmentAction,
  rotateEnvironmentAction,
} from "@/features/deploy/action";

type Run = ReturnType<typeof useRun>["run"];

type AccessTabProps = {
  environment: EnvironmentSummary;
  /** 可以勾选的集群：没有被吊销的全部集群 */
  clusterIds: string[];
  /** 允许部署到这个集群的应用 token */
  appTokens: AppTokenSummary[];
};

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

/** 签发应用 token 的表单。签发会换掉这个应用原来的 token，所以集群要勾全 */
function IssueToken({
  clusterId,
  clusterIds,
  pending,
  run,
  showSecret,
}: SectionProps & { clusterId: string; clusterIds: string[] }) {
  // 这个集群被吊销时不在可选的集群里，不能默认勾上
  const initial = clusterIds.includes(clusterId) ? [clusterId] : [];
  const [appId, setAppId] = useState("");
  const [clusters, setClusters] = useState<string[]>(initial);

  const toggle = (id: string, checked: boolean) =>
    setClusters((current) =>
      checked ? [...current, id] : current.filter((item) => item !== id)
    );

  const submit = () =>
    run(
      () => issueAppTokenAction({ appId, clusters }),
      (token) => {
        showSecret({
          title: `应用 ${appId} 的部署 token`,
          value: token,
          hint: "在应用仓库的 CI 里设置 CYCLOPS_TOKEN 为这个值。重新签发后旧 token 失效。",
        });
        setAppId("");
        setClusters(initial);
      }
    );

  return (
    <>
      <fieldset className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <legend className="sr-only">允许部署到的集群</legend>
        <span className="text-muted-foreground">允许部署到</span>
        {clusterIds.map((id) => (
          <label className="flex items-center gap-1.5" key={id}>
            <input
              checked={clusters.includes(id)}
              onChange={(event) => toggle(id, event.target.checked)}
              type="checkbox"
            />
            <span className="font-mono text-[13px]">{id}</span>
          </label>
        ))}
      </fieldset>
      <div className="mt-2 flex max-w-md items-center gap-2">
        <Input
          aria-label="应用 id"
          className={FIELD}
          onChange={(event) => setAppId(event.target.value.trim())}
          placeholder="应用 id（.cyclops/cyclops.yaml 里的 id）"
          value={appId}
        />
        <Button
          className={BTN_SM}
          disabled={pending || appId === "" || clusters.length === 0}
          onClick={submit}
          size="sm"
        >
          签发
        </Button>
      </div>
    </>
  );
}

/** 应用 token：给用 .cyclops/ 发布的应用的 CI 用 */
function AppTokens({
  clusterId,
  clusterIds,
  appTokens,
  pending,
  run,
  showSecret,
}: SectionProps & {
  clusterId: string;
  clusterIds: string[];
  appTokens: AppTokenSummary[];
}) {
  return (
    <section className={cn(CARD, "overflow-hidden")}>
      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={SECTION_TITLE}>应用 token</h2>
          <Link
            className="text-[13px] text-muted-foreground underline hover:text-foreground"
            href={`/deploy/apps?env=${encodeURIComponent(clusterId)}`}
          >
            用 .cyclops/ 发布的应用（旧）
          </Link>
        </div>
        <p className="mt-2 text-muted-foreground text-sm leading-[22px]">
          给应用仓库的 CI
          用：只能发布这一个应用，并且只能部署到勾选的集群。一个应用只有一个
          token，重新签发或吊销对它能部署的所有集群都生效。
        </p>
        <IssueToken
          clusterId={clusterId}
          clusterIds={clusterIds}
          pending={pending}
          run={run}
          showSecret={showSecret}
        />
      </div>
      <Table className="min-w-[640px] border-t">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(TH, TABLE_FIRST)}>应用</TableHead>
            <TableHead className={TH}>允许部署到</TableHead>
            <TableHead className={TH}>签发人</TableHead>
            <TableHead className={TH}>签发时间</TableHead>
            <TableHead className={cn(TH, TABLE_LAST)}>操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {appTokens.map((token) => (
            <TableRow className={TABLE_ROW} key={token.appId}>
              <TableCell className={cn(TD, TABLE_FIRST, "font-semibold")}>
                {token.appId}
              </TableCell>
              <TableCell className={cn(TD, "font-mono text-[13px]")}>
                {token.clusters.join("、")}
              </TableCell>
              <TableCell className={TD}>{token.createdBy ?? "—"}</TableCell>
              <TableCell className={TD}>
                <LocalTime format="full" value={token.createdAt} />
              </TableCell>
              <TableCell className={cn(TD, TABLE_LAST)}>
                <Button
                  className={cn(BTN_SM, BTN_DANGER)}
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => revokeAppTokenAction(token.appId),
                      () => toast.success(`已吊销 ${token.appId} 的 token`)
                    )
                  }
                  size="sm"
                  variant="ghost"
                >
                  吊销
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {appTokens.length === 0 && (
        <div className="border-t px-6 py-8 text-center text-muted-foreground text-sm">
          还没有能部署到这个集群的应用 token。
        </div>
      )}
    </section>
  );
}

/** 「接入」tab：这个集群的 agent 和凭证、凭证的说明、应用 token */
export function AccessTab({
  environment,
  clusterIds,
  appTokens,
}: AccessTabProps) {
  const { pending, run } = useRun();
  // 密钥只显示一次：状态放在这里，页面刷新（router.refresh）时不会丢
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
      <AppTokens
        appTokens={appTokens}
        clusterId={environment.id}
        clusterIds={clusterIds}
        pending={pending}
        run={run}
        showSecret={setSecret}
      />
      <SecretDialog onClose={() => setSecret(null)} secret={secret} />
    </div>
  );
}
