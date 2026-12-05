"use client";

import { registryCredentialContext } from "@repo/agent-protocol/namespace";
import { sealSecret } from "@repo/agent-protocol/secret";
import type {
  NamespaceScope,
  NamespaceSecretsView,
} from "@repo/services/deploy";
import {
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
import { useState, useTransition } from "react";

import { FIELD, HINT } from "@/components/design/styles";
import { setRegistryCredentialAction } from "./action";

const HOST_PATTERN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/;
const USERNAME_PATTERN = /^[^\s:]+$/;
const OCI_PREFIX = /^oci:\/\//;

/** 设计稿里的弹窗：480px 宽、10px 圆角、靠上、没有关闭叉 */
export const SECRET_DIALOG =
  "top-40 translate-y-0 gap-0 rounded-[10px] sm:max-w-[480px]";

/** chart 地址里的仓库地址：oci:// 后面的第一段 */
export function chartRegistryHost(chartRef: string): string {
  return (chartRef.replace(OCI_PREFIX, "").split("/")[0] ?? "").toLowerCase();
}

type RegistryCredentialDialogProps = {
  scope: NamespaceScope;
  /** 这个集群的公钥；没有就不能录入 */
  publicKey: string | null;
  /**
   * chart：仓库地址取自新建应用页填的 chart 地址，不能改；
   * new：在「凭证与 Secrets」里新增，仓库地址自己填；
   * reset：重新设置已有的一条，仓库地址不能改
   */
  mode: "chart" | "new" | "reset";
  host?: string;
  username?: string;
  onClose: () => void;
  onSaved: (view: NamespaceSecretsView) => void;
};

function HostHint({ mode }: { mode: RegistryCredentialDialogProps["mode"] }) {
  if (mode === "chart") {
    return <span className={HINT}>取自上面填的 Chart 地址</span>;
  }
  if (mode === "new") {
    return (
      <span className={HINT}>
        只填主机名，可以带端口；和 chart 地址里 oci://
        后面的第一段完全相同才会用上。
      </span>
    );
  }
  return null;
}

function problemOf(host: string, username: string, password: string) {
  if (!HOST_PATTERN.test(host)) {
    return "仓库地址只填主机名，可以带端口，如 ghcr.io";
  }
  if (!USERNAME_PATTERN.test(username)) {
    return "用户名不能为空，不能有空白和冒号";
  }
  return password ? null : "密码不能为空";
}

/** 添加或重新设置一个仓库凭证：密码在浏览器里用集群公钥加密后才提交 */
export function RegistryCredentialDialog({
  scope,
  publicKey,
  mode,
  host: initialHost = "",
  username: initialUsername = "",
  onClose,
  onSaved,
}: RegistryCredentialDialogProps) {
  const [pending, startTransition] = useTransition();
  const [host, setHost] = useState(initialHost);
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState("");

  const submit = () => {
    const target = host.trim().toLowerCase();
    const user = username.trim();
    const problem = problemOf(target, user, password);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (!publicKey) {
      toast.error("这个集群还没有上报公钥，不能录入");
      return;
    }
    startTransition(async () => {
      const result = await setRegistryCredentialAction({
        scope,
        host: target,
        username: user,
        sealed: await sealSecret(
          publicKey,
          registryCredentialContext(
            scope.environmentId,
            scope.namespace,
            target
          ),
          password
        ),
      });
      setPassword("");
      if (result.success) {
        toast.success(`已保存 ${target}`);
        onSaved(result.data);
        onClose();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <Dialog onOpenChange={(open) => !open && onClose()} open>
      <DialogContent className={SECRET_DIALOG} showCloseButton={false}>
        <DialogHeader className="gap-1.5">
          <DialogTitle>
            {mode === "reset" ? `重新设置 ${initialHost}` : "添加仓库凭证"}
          </DialogTitle>
          <DialogDescription className="text-[13px]">
            保存到 <span className="font-mono">{scope.environmentId}</span>{" "}
            的命名空间 <span className="font-mono">{scope.namespace}</span>
            ，这个命名空间里的应用都能用，拉 chart 和拉镜像时都会用上。
            {mode === "chart" && "之后在「凭证与 Secrets」里管理。"}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-[18px] flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="registry-host">仓库地址</Label>
            <Input
              autoComplete="off"
              className={`${FIELD} font-mono text-[13px] read-only:bg-muted/50 read-only:text-muted-foreground md:text-[13px]`}
              id="registry-host"
              onChange={(event) => setHost(event.target.value)}
              placeholder="ghcr.io"
              readOnly={mode !== "new"}
              value={host}
            />
            <HostHint mode={mode} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="registry-username">用户名</Label>
            <Input
              autoComplete="off"
              className={FIELD}
              id="registry-username"
              onChange={(event) => setUsername(event.target.value)}
              value={username}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="registry-password">密码或令牌</Label>
            <Input
              autoComplete="new-password"
              className={FIELD}
              id="registry-password"
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              value={password}
            />
            <span className={HINT}>
              用集群公钥加密后直接写进集群，这里不保存，之后也看不到。
            </span>
          </div>
        </div>
        <DialogFooter className="mt-[22px]">
          <Button disabled={pending} onClick={onClose} variant="outline">
            取消
          </Button>
          <Button disabled={pending} onClick={submit}>
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
