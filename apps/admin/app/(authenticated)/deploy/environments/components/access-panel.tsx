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
  revokeEnvironmentAction,
  rotateEnvironmentAction,
} from "@/features/deploy/action";

/** 只显示一次的密钥：附带安装说明的 agent 凭证 */
type Secret = { title: string; value: string; hint: string };

type AccessPanelProps = {
  environments: EnvironmentSummary[];
};

function formatTime(value: string | null) {
  return value ? new Date(value).toLocaleString("zh-CN") : "—";
}

function credentialSecret(credential: IssuedCredential): Secret {
  const install = `helm upgrade --install cyclops-agent oci://registry-1.docker.io/36node/cyclops-chart -n cyclops-agent --create-namespace \\\n  --set controlPlane.enabled=false --set agent.enabled=true \\\n  --set agent.envId=${credential.environmentId} --set agent.mqtt.url=wss://<mqtt 域名>/mqtt \\\n  --set agent.mqtt.password=<上面的凭证>`;
  return {
    title: `集群 ${credential.environmentId} 的 agent 凭证`,
    value: credential.password,
    hint: `在目标集群上安装 agent：\n${install}`,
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

export function AccessPanel({ environments }: AccessPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [secret, setSecret] = useState<Secret | null>(null);
  const [creating, setCreating] = useState(false);
  const [envId, setEnvId] = useState("");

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
          <h2 className="font-medium">集群</h2>
          <Button onClick={() => setCreating(true)} size="sm">
            登记集群
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>集群</TableHead>
              <TableHead>agent 状态</TableHead>
              <TableHead>agent 版本</TableHead>
              <TableHead>最后心跳</TableHead>
              <TableHead>凭证签发时间</TableHead>
              <TableHead>公钥指纹</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {environments.length === 0 && (
              <TableRow>
                <TableCell className="text-muted-foreground" colSpan={7}>
                  还没有集群。先登记集群拿到凭证，再到目标集群里安装 agent。
                </TableCell>
              </TableRow>
            )}
            {environments.map((environment) => (
              <TableRow key={environment.id}>
                <TableCell className="font-medium">{environment.id}</TableCell>
                <TableCell>{statusBadge(environment)}</TableCell>
                <TableCell>{environment.agentVersion ?? "—"}</TableCell>
                <TableCell>{formatTime(environment.lastSeenAt)}</TableCell>
                <TableCell>
                  {formatTime(environment.credentialIssuedAt)}
                </TableCell>
                <TableCell
                  className="font-mono text-xs"
                  title={
                    environment.publicKeyFingerprint
                      ? `${environment.publicKeyFingerprint}（和 agent 日志里的「公钥指纹」核对）`
                      : "agent 还没有上报公钥，不能给这个集群录入 Secret"
                  }
                >
                  {environment.publicKeyFingerprint
                    ? `${environment.publicKeyFingerprint.slice(0, 16)}…`
                    : "—"}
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

      <Dialog onOpenChange={setCreating} open={creating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>登记集群</DialogTitle>
            <DialogDescription>
              一个集群一个 agent。登记后会生成 agent 的凭证。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="env-id">集群 id</Label>
              <Input
                id="env-id"
                onChange={(event) => setEnvId(event.target.value)}
                placeholder="如 k8s-prod、dengbao-01"
                value={envId}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              data-dialog-primary=""
              disabled={pending || !envId}
              onClick={() =>
                run(
                  () => createEnvironmentAction({ id: envId }),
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
        <DialogContent className="sm:max-w-2xl" data-dialog-info="">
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
