"use client";

import type {
  EnvironmentSummary,
  IssuedCredential,
} from "@repo/services/deploy";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  createEnvironmentAction,
  issueAppTokenAction,
  revokeAppTokenAction,
  revokeEnvironmentAction,
  rotateEnvironmentAction,
} from "@/features/deploy/action";

const TYPE_LABELS = {
  helm: "Kubernetes（helm）",
  compose: "Docker（compose）",
};

type AppToken = { appId: string; createdBy: string | null; createdAt: string };

/** 只显示一次的密钥：凭证或 token，附带怎么用 */
type Secret = { title: string; value: string; hint: string };

type AccessPanelProps = {
  environments: EnvironmentSummary[];
  appTokens: AppToken[];
};

function formatTime(value: string | null) {
  return value ? new Date(value).toLocaleString("zh-CN") : "—";
}

function credentialSecret(credential: IssuedCredential): Secret {
  const install =
    credential.type === "helm"
      ? `helm upgrade --install cyclops-agent <agent chart> -n cyclops-agent --create-namespace \\\n  --set envId=${credential.environmentId} --set mqtt.url=wss://<mqtt 域名>/mqtt \\\n  --set mqtt.password=<上面的凭证>`
      : `CYCLOPS_ENV_ID=${credential.environmentId} MQTT_BROKER_URL=wss://<mqtt 域名>/mqtt \\\n  MQTT_PASSWORD=<上面的凭证> docker compose -f compose.yaml up -d`;
  return {
    title: `环境 ${credential.environmentId} 的 agent 凭证`,
    value: credential.password,
    hint: `在目标${credential.type === "helm" ? "集群" : "主机"}上安装 agent：\n${install}`,
  };
}

function statusBadge(environment: EnvironmentSummary) {
  if (environment.revoked) {
    return <Badge variant="destructive">已吊销</Badge>;
  }
  return (
    <Badge variant={environment.online ? "default" : "secondary"}>
      {environment.online ? "在线" : "离线"}
    </Badge>
  );
}

export function AccessPanel({ environments, appTokens }: AccessPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [secret, setSecret] = useState<Secret | null>(null);
  const [creating, setCreating] = useState(false);
  const [envId, setEnvId] = useState("");
  const [envType, setEnvType] = useState<"helm" | "compose">("helm");
  const [appId, setAppId] = useState("");

  /** 执行一个 action，失败时提示；成功后刷新列表 */
  const run = <T,>(
    action: () => Promise<
      | { success: true; data: T }
      | { success: false; error: { message: string } }
    >,
    onSuccess: (data: T) => void
  ) => {
    startTransition(async () => {
      const result = await action();
      if (result.success) {
        onSuccess(result.data);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <div className="space-y-10">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-medium">环境</h2>
          <Button onClick={() => setCreating(true)} size="sm">
            登记环境
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>环境</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>agent 状态</TableHead>
              <TableHead>agent 版本</TableHead>
              <TableHead>最后心跳</TableHead>
              <TableHead>凭证签发时间</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {environments.length === 0 && (
              <TableRow>
                <TableCell className="text-muted-foreground" colSpan={7}>
                  还没有环境。先登记环境拿到凭证，再到目标集群或主机上安装
                  agent。
                </TableCell>
              </TableRow>
            )}
            {environments.map((environment) => (
              <TableRow key={environment.id}>
                <TableCell className="font-medium">{environment.id}</TableCell>
                <TableCell>{TYPE_LABELS[environment.type]}</TableCell>
                <TableCell>{statusBadge(environment)}</TableCell>
                <TableCell>{environment.agentVersion ?? "—"}</TableCell>
                <TableCell>{formatTime(environment.lastSeenAt)}</TableCell>
                <TableCell>
                  {formatTime(environment.credentialIssuedAt)}
                </TableCell>
                <TableCell className="space-x-2 text-right">
                  <Button
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => rotateEnvironmentAction(environment.id),
                        (credential) => setSecret(credentialSecret(credential))
                      )
                    }
                    size="sm"
                    variant="outline"
                  >
                    重新签发凭证
                  </Button>
                  <Button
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
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section>
        <h2 className="mb-1 font-medium">应用 token</h2>
        <p className="mb-3 text-muted-foreground text-sm">
          给应用仓库的 CI 用：只能发布、部署这一个应用。
        </p>
        <div className="mb-3 flex max-w-md items-center gap-2">
          <Input
            aria-label="应用 id"
            onChange={(event) => setAppId(event.target.value)}
            placeholder="应用 id（.cyclops/cyclops.yaml 里的 id）"
            value={appId}
          />
          <Button
            disabled={pending || !appId}
            onClick={() =>
              run(
                () => issueAppTokenAction(appId),
                (token) => {
                  setSecret({
                    title: `应用 ${appId} 的部署 token`,
                    value: token,
                    hint: "在应用仓库的 CI 里设置 CYCLOPS_TOKEN 为这个值。重新签发后旧 token 失效。",
                  });
                  setAppId("");
                }
              )
            }
            size="sm"
          >
            签发
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>应用</TableHead>
              <TableHead>签发人</TableHead>
              <TableHead>签发时间</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {appTokens.length === 0 && (
              <TableRow>
                <TableCell className="text-muted-foreground" colSpan={4}>
                  还没有签发过应用 token。
                </TableCell>
              </TableRow>
            )}
            {appTokens.map((token) => (
              <TableRow key={token.appId}>
                <TableCell className="font-medium">{token.appId}</TableCell>
                <TableCell>{token.createdBy ?? "—"}</TableCell>
                <TableCell>{formatTime(token.createdAt)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => revokeAppTokenAction(token.appId),
                        () => toast.success(`已吊销 ${token.appId} 的 token`)
                      )
                    }
                    size="sm"
                    variant="outline"
                  >
                    吊销
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <Dialog onOpenChange={setCreating} open={creating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>登记环境</DialogTitle>
            <DialogDescription>
              一个环境对应一个 K8s 集群或一台 docker 主机。登记后会生成 agent
              的凭证。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="env-id">环境 id</Label>
              <Input
                id="env-id"
                onChange={(event) => setEnvId(event.target.value)}
                placeholder="如 k8s-prod、dengbao-01"
                value={envId}
              />
            </div>
            <div className="grid gap-2">
              <Label>类型</Label>
              <Select
                onValueChange={(value) =>
                  setEnvType(value as "helm" | "compose")
                }
                value={envType}
              >
                <SelectTrigger aria-label="类型" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="helm">{TYPE_LABELS.helm}</SelectItem>
                  <SelectItem value="compose">{TYPE_LABELS.compose}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button
              disabled={pending || !envId}
              onClick={() =>
                run(
                  () => createEnvironmentAction({ id: envId, type: envType }),
                  (credential) => {
                    setCreating(false);
                    setEnvId("");
                    setSecret(credentialSecret(credential));
                  }
                )
              }
            >
              登记
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog onOpenChange={(open) => !open && setSecret(null)} open={!!secret}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{secret?.title}</DialogTitle>
            <DialogDescription>
              只显示这一次，关闭后无法再查看；丢了就重新签发。
            </DialogDescription>
          </DialogHeader>
          <pre className="select-all overflow-auto rounded-md bg-muted p-3 text-sm">
            {secret?.value}
          </pre>
          <pre className="overflow-auto whitespace-pre-wrap text-muted-foreground text-xs">
            {secret?.hint}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
