"use client";

import type { ClusterNamespaceSummary } from "@repo/services/deploy";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { useState } from "react";

import {
  FIELD,
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_LAST,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import {
  createNamespaceAction,
  enableNamespaceRegistryAction,
  setNamespaceAccountAction,
  transferNamespaceOwnerAction,
} from "@/features/apps/action";
import { BTN_SM, useRun } from "@/features/clusters";

type RowProps = { environmentId: string; item: ClusterNamespaceSummary };

function CreateNamespace({ environmentId }: { environmentId: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const { pending, run } = useRun();
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!pending) {
          setOpen(next);
          if (!next) {
            setName("");
          }
        }
      }}
      open={open}
    >
      <DialogTrigger asChild>
        <Button className={BTN_SM}>新建命名空间</Button>
      </DialogTrigger>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || !name.trim()) {
              return;
            }
            run(
              () => createNamespaceAction({ environmentId, name: name.trim() }),
              () => {
                setOpen(false);
                setName("");
                toast.success("已新建命名空间");
              }
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>新建命名空间</DialogTitle>
            <DialogDescription>
              新建后可以为其他账号添加访问权限。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="namespace-name">名称</Label>
            <Input
              className={cn(FIELD, "font-mono")}
              id="namespace-name"
              onChange={(event) => setName(event.target.value)}
              placeholder="如 team-data"
              value={name}
            />
          </div>
          <DialogFooter>
            <Button disabled={pending || !name.trim()} type="submit">
              新建
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ManageNamespace({ environmentId, item }: RowProps) {
  const [panel, setPanel] = useState<"manage" | "migration" | null>(null);
  const [owner, setOwner] = useState("");
  const [account, setAccount] = useState("");
  const { pending, run } = useRun();
  const target = { environmentId, name: item.name };
  const setAccess = (username: string, allowed: boolean) =>
    run(
      () =>
        setNamespaceAccountAction({ ...target, account: username, allowed }),
      () => {
        if (allowed) {
          setAccount("");
        }
        toast.success(allowed ? "已添加访问账号" : "已移除访问账号");
      }
    );
  const migration = panel === "migration";
  return (
    <Dialog
      onOpenChange={(open) => {
        if (pending) {
          return;
        }
        if (open) {
          setOwner(item.owner ?? "");
          setAccount("");
          setPanel("manage");
        } else {
          setPanel(null);
        }
      }}
      open={panel !== null}
    >
      <DialogTrigger asChild>
        <Button
          aria-label={`管理 ${item.name}`}
          className={BTN_SM}
          variant="ghost"
        >
          管理
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {migration ? "启用账号默认凭证" : "管理命名空间"}
          </DialogTitle>
          <DialogDescription className="break-all">
            {item.name}
          </DialogDescription>
        </DialogHeader>
        {migration ? (
          <>
            <p className="text-sm">
              请先录入归属账号的仓库凭证，并迁移特殊镜像凭证。启用后会整组替换此命名空间的旧默认凭证。
            </p>
            <DialogFooter>
              <Button
                disabled={pending}
                onClick={() => setPanel("manage")}
                variant="outline"
              >
                返回
              </Button>
              <Button
                disabled={pending || !item.owner}
                onClick={() =>
                  run(
                    () => enableNamespaceRegistryAction(target),
                    () => {
                      setPanel(null);
                      toast.success("已启用账号默认凭证");
                    }
                  )
                }
              >
                确认已迁移
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const nextOwner = owner.trim();
                if (!pending && nextOwner && nextOwner !== item.owner) {
                  run(
                    () =>
                      transferNamespaceOwnerAction({
                        ...target,
                        owner: nextOwner,
                      }),
                    () => toast.success("已保存归属")
                  );
                }
              }}
            >
              <Label htmlFor={`owner-${item.name}`}>归属账号</Label>
              <div className="flex gap-2">
                <Input
                  className={FIELD}
                  id={`owner-${item.name}`}
                  onChange={(event) => setOwner(event.target.value)}
                  value={owner}
                />
                <Button
                  disabled={
                    pending || !owner.trim() || owner.trim() === item.owner
                  }
                  type="submit"
                  variant="outline"
                >
                  保存归属
                </Button>
              </div>
              <p className="text-muted-foreground text-xs">
                变更归属会替换默认凭证，访问名单独立管理。
              </p>
            </form>
            <form
              className="grid gap-2 border-t pt-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!pending && account.trim()) {
                  setAccess(account.trim(), true);
                }
              }}
            >
              <Label htmlFor={`account-${item.name}`}>可以使用的账号</Label>
              {item.accounts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {item.accounts.map((username) => (
                    <Tag className="gap-1" key={username}>
                      {username}
                      <button
                        aria-label={`移除 ${username}`}
                        disabled={pending}
                        onClick={() => setAccess(username, false)}
                        type="button"
                      >
                        ×
                      </button>
                    </Tag>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Input
                  className={FIELD}
                  id={`account-${item.name}`}
                  onChange={(event) => setAccount(event.target.value)}
                  placeholder="账号"
                  value={account}
                />
                <Button
                  disabled={pending || !account.trim()}
                  type="submit"
                  variant="outline"
                >
                  添加账号
                </Button>
              </div>
            </form>
            {item.registryMigrationPending && (
              <DialogFooter>
                <Button
                  disabled={pending || !item.owner}
                  onClick={() => setPanel("migration")}
                  variant="outline"
                >
                  迁移默认凭证
                </Button>
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RegistryStatus({ item }: { item: ClusterNamespaceSummary }) {
  if (item.registryMigrationPending) {
    return <Tag tone="warn">待确认迁移</Tag>;
  }
  if (item.registryError) {
    return (
      <div className="max-w-64 space-y-1 whitespace-normal">
        <Tag tone="bad">同步失败</Tag>
        <p className="break-all text-muted-foreground text-xs">
          {item.registryError}
        </p>
      </div>
    );
  }
  return item.registryPending ? (
    <Tag tone="warn">待同步</Tag>
  ) : (
    <Tag tone="ok">已同步</Tag>
  );
}

export function NamespacesPanel({
  environmentId,
  namespaces,
}: {
  environmentId: string;
  namespaces: ClusterNamespaceSummary[];
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[640px] text-muted-foreground text-sm">
          归属账号提供默认仓库凭证，访问名单决定谁能管理其中的应用。管理员可以访问全部命名空间。
        </p>
        <CreateNamespace environmentId={environmentId} />
      </div>
      <div className={TABLE_FRAME}>
        <Table className="min-w-[760px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={cn(TH, TABLE_FIRST)}>命名空间</TableHead>
              <TableHead className={TH}>归属账号</TableHead>
              <TableHead className={TH}>可以使用的账号</TableHead>
              <TableHead className={TH}>应用</TableHead>
              <TableHead className={TH}>默认凭证</TableHead>
              <TableHead className={cn(TH, TABLE_LAST)}>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {namespaces.map((item) => (
              <TableRow className={TABLE_ROW} key={item.name}>
                <TableCell
                  className={cn(
                    TD,
                    TABLE_FIRST,
                    "font-mono font-semibold text-[13px]"
                  )}
                >
                  {item.name}
                </TableCell>
                <TableCell className={TD}>{item.owner ?? "未指定"}</TableCell>
                <TableCell className={cn(TD, "whitespace-normal")}>
                  <div className="flex flex-wrap gap-1.5">
                    {item.accounts.length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      item.accounts.map((account) => (
                        <Tag key={account}>{account}</Tag>
                      ))
                    )}
                  </div>
                </TableCell>
                <TableCell className={TD}>{item.apps} 个</TableCell>
                <TableCell className={TD}>
                  <RegistryStatus item={item} />
                </TableCell>
                <TableCell className={cn(TD, TABLE_LAST)}>
                  <ManageNamespace environmentId={environmentId} item={item} />
                </TableCell>
              </TableRow>
            ))}
            {namespaces.length === 0 && (
              <TableRow>
                <TableCell
                  className="py-8 text-center text-muted-foreground"
                  colSpan={6}
                >
                  还没有命名空间
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
