"use client";

import type { IssuedCredential } from "@repo/services/deploy";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@repo/ui";

/** 只显示一次的密钥：凭证或 token，附带怎么用 */
export type Secret = { title: string; value: string; hint: string };

/** agent 凭证和安装 agent 的命令 */
export function credentialSecret(credential: IssuedCredential): Secret {
  const install = `helm upgrade --install cyclops-agent oci://registry-1.docker.io/36node/cyclops-chart -n cyclops-agent --create-namespace \\\n  --set controlPlane.enabled=false --set agent.enabled=true \\\n  --set agent.envId=${credential.environmentId} --set agent.mqtt.url=wss://<mqtt 域名>/mqtt \\\n  --set agent.mqtt.password=<上面的凭证>`;
  return {
    title: `集群 ${credential.environmentId} 的 agent 凭证`,
    value: credential.password,
    hint: `在目标集群上安装 agent：\n${install}`,
  };
}

type SecretDialogProps = {
  secret: Secret | null;
  onClose: () => void;
};

/** 「凭证只显示一次」的对话框 */
export function SecretDialog({ secret, onClose }: SecretDialogProps) {
  return (
    <Dialog onOpenChange={(open) => !open && onClose()} open={secret !== null}>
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
  );
}
