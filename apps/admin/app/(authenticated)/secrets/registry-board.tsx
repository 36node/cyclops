"use client";

import type { listAccountRegistry } from "@repo/services/deploy";
import { Button, confirm, Input, Label, toast } from "@repo/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { removeRegistryAction, saveRegistryAction } from "./registry-action";

type Data = Awaited<ReturnType<typeof listAccountRegistry>>;

export function RegistryBoard({
  username,
  data,
}: {
  username: string;
  data: Data;
}) {
  const router = useRouter();
  const [host, setHost] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [pending, startTransition] = useTransition();
  const save = () =>
    startTransition(async () => {
      const result = await saveRegistryAction({
        host,
        username: user,
        password,
      });
      setPassword("");
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success("已保存，所属命名空间将同步更新");
      setHost("");
      setUser("");
      router.refresh();
    });
  const remove = async (address: string) => {
    if (
      !(await confirm({
        title: `删除 ${address} 的凭证？`,
        description:
          "会从你名下的全部命名空间移除默认凭证，之后可能无法拉取私有镜像或 chart。",
        variant: "destructive",
      }))
    ) {
      return;
    }
    startTransition(async () => {
      const result = await removeRegistryAction(address);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success("已删除，等待各命名空间同步");
      router.refresh();
    });
  };
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-semibold text-2xl">仓库凭证</h1>
        <p className="mt-2 text-muted-foreground">
          账号 {username}{" "}
          的凭证自动用于其名下全部命名空间。控制端加密保存，密码不可查看。应用
          Secrets 在应用配置中维护。
        </p>
      </div>
      <form
        className="grid max-w-xl gap-3 rounded-lg border p-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Label htmlFor="registry-host">仓库地址</Label>
        <Input
          id="registry-host"
          onChange={(event) => setHost(event.target.value)}
          placeholder="harbor.example.com"
          required
          value={host}
        />
        <Label htmlFor="registry-user">用户名</Label>
        <Input
          id="registry-user"
          onChange={(event) => setUser(event.target.value)}
          required
          value={user}
        />
        <Label htmlFor="registry-password">密码或令牌</Label>
        <Input
          autoComplete="new-password"
          id="registry-password"
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
        <Button disabled={pending} type="submit">
          保存凭证
        </Button>
      </form>
      <div className="space-y-2">
        {data.credentials.length === 0 && (
          <p className="text-muted-foreground">
            尚未添加仓库凭证，公开仓库无需配置。
          </p>
        )}
        {data.credentials.map((entry) => (
          <div
            className="flex items-center justify-between gap-4 rounded-lg border p-3"
            key={entry.id}
          >
            <div>
              <p className="font-mono">{entry.host}</p>
              <p className="text-muted-foreground text-sm">{entry.username}</p>
            </div>
            <div className="flex gap-2">
              <Button
                disabled={pending}
                onClick={() => {
                  setHost(entry.host);
                  setUser(entry.username);
                  setPassword("");
                }}
                variant="outline"
              >
                重新设置
              </Button>
              <Button
                disabled={pending}
                onClick={() => remove(entry.host)}
                variant="outline"
              >
                删除
              </Button>
            </div>
          </div>
        ))}
      </div>
      <section className="space-y-2">
        <h2 className="font-semibold">命名空间同步状态</h2>
        {data.namespaces.length === 0 && (
          <p className="text-muted-foreground">目前没有归属于你的命名空间。</p>
        )}
        {data.namespaces.map((entry) => (
          <div
            className="rounded-lg border p-3"
            key={`${entry.environmentId}/${entry.name}`}
          >
            <span className="font-mono">
              {entry.environmentId}/{entry.name}
            </span>
            <p className="text-muted-foreground text-sm">
              {(entry.registryMigrationPending
                ? "待管理员确认迁移"
                : entry.registryError) ??
                (entry.registryVersion === entry.registrySyncedVersion
                  ? "已同步"
                  : "待同步，agent 上线后自动继续")}
            </p>
          </div>
        ))}
        <Button onClick={() => router.refresh()} variant="outline">
          刷新状态
        </Button>
      </section>
    </div>
  );
}
