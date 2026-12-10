"use client";

import type { ClusterNamespaceSummary } from "@repo/services/deploy";
import { Button, Input, Label, toast } from "@repo/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  createNamespaceAction,
  enableNamespaceRegistryAction,
  setNamespaceAccountAction,
  transferNamespaceOwnerAction,
} from "@/features/apps/action";

function NamespaceRow({
  environmentId,
  item,
}: {
  environmentId: string;
  item: ClusterNamespaceSummary;
}) {
  const router = useRouter();
  const [owner, setOwner] = useState(item.owner ?? "");
  const [account, setAccount] = useState("");
  const [pending, startTransition] = useTransition();
  const run = (
    action: () => Promise<{ success: boolean; error?: { message: string } }>
  ) =>
    startTransition(async () => {
      const result = await action();
      if (!result.success) {
        toast.error(result.error?.message ?? "操作失败");
        return;
      }
      toast.success("已保存");
      router.refresh();
    });
  const setAccess = (username: string, allowed: boolean) =>
    run(() =>
      setNamespaceAccountAction({
        environmentId,
        name: item.name,
        account: username,
        allowed,
      })
    );
  return (
    <section className="space-y-3 rounded-lg border p-4">
      {item.registryMigrationPending && (
        <div className="rounded border p-3">
          <p>
            请先重新录入归属账号的仓库凭证，并迁移特殊镜像凭证。启用后将整组替换此命名空间的旧默认凭证。
          </p>
          <Button
            disabled={pending || !item.owner}
            onClick={() =>
              run(() =>
                enableNamespaceRegistryAction({
                  environmentId,
                  name: item.name,
                })
              )
            }
          >
            确认已迁移，启用账号默认凭证
          </Button>
        </div>
      )}
      <div className="flex justify-between gap-3">
        <h3 className="font-mono font-semibold">{item.name}</h3>
        <span>{item.apps} 个应用</span>
      </div>
      <div className="flex items-center gap-2">
        <Label htmlFor={`owner-${item.name}`}>归属账号</Label>
        <Input
          className="max-w-xs"
          id={`owner-${item.name}`}
          onChange={(event) => setOwner(event.target.value)}
          value={owner}
        />
        <Button
          disabled={pending || !owner.trim() || owner === item.owner}
          onClick={() =>
            run(() =>
              transferNamespaceOwnerAction({
                environmentId,
                name: item.name,
                owner,
              })
            )
          }
          variant="outline"
        >
          保存归属
        </Button>
      </div>
      <p className="text-muted-foreground text-sm">
        {item.registryError ??
          (item.registryPending ? "默认仓库凭证待同步" : "默认仓库凭证已同步")}
        。更改归属会替换默认凭证，不改变访问名单。
      </p>
      <div className="flex flex-wrap gap-2">
        {item.accounts.map((username) => (
          <Button
            disabled={pending}
            key={username}
            onClick={() => setAccess(username, false)}
            variant="outline"
          >
            {username} ×
          </Button>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          aria-label={`为 ${item.name} 添加访问账号`}
          className="max-w-xs"
          onChange={(event) => setAccount(event.target.value)}
          placeholder="可访问账号"
          value={account}
        />
        <Button
          disabled={pending || !account.trim()}
          onClick={() => setAccess(account, true)}
          variant="outline"
        >
          添加访问账号
        </Button>
      </div>
    </section>
  );
}

export function NamespacesPanel({
  environmentId,
  namespaces,
}: {
  environmentId: string;
  namespaces: ClusterNamespaceSummary[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground">
        归属账号提供默认仓库凭证；访问名单决定谁能管理其中的应用。管理员可以访问全部命名空间。
      </p>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const result = await createNamespaceAction({ environmentId, name });
            if (!result.success) {
              toast.error(result.error.message);
              return;
            }
            setName("");
            router.refresh();
          });
        }}
      >
        <Input
          aria-label="新命名空间名称"
          onChange={(event) => setName(event.target.value)}
          placeholder="命名空间名称"
          value={name}
        />
        <Button disabled={pending || !name} type="submit">
          新建命名空间
        </Button>
      </form>
      {namespaces.map((item) => (
        <NamespaceRow
          environmentId={environmentId}
          item={item}
          key={item.name}
        />
      ))}
    </div>
  );
}
