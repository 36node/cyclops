"use client";

import type { ClusterNamespaceSummary } from "@repo/services/deploy";
import {
  Button,
  cn,
  confirm,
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
  deleteNamespaceAction,
  setNamespaceAccountAction,
} from "@/features/apps/action";
import { BTN, BTN_DANGER, BTN_SM, MONO_SM, useRun } from "@/features/clusters";

type Run = ReturnType<typeof useRun>["run"];

type NamespacesPanelProps = {
  environmentId: string;
  namespaces: ClusterNamespaceSummary[];
};

type RowProps = {
  environmentId: string;
  item: ClusterNamespaceSummary;
  pending: boolean;
  run: Run;
};

/** 「新建命名空间」按钮和它的对话框 */
function CreateNamespace({
  environmentId,
  pending,
  run,
}: Omit<RowProps, "item">) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");

  const submit = () =>
    run(
      () => createNamespaceAction({ environmentId, name }),
      () => {
        setOpen(false);
        setName("");
        toast.success("已新建命名空间");
      }
    );

  return (
    <>
      <Button className={BTN_SM} onClick={() => setOpen(true)} size="sm">
        新建命名空间
      </Button>
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建命名空间</DialogTitle>
            <DialogDescription>
              新建的是共享命名空间，建好后再把账号加进去。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="namespace-name">名称</Label>
            <Input
              className={cn(FIELD, "font-mono")}
              id="namespace-name"
              onChange={(event) => setName(event.target.value.trim())}
              placeholder="如 team-data"
              value={name}
            />
          </div>
          <DialogFooter>
            <Button
              className={BTN}
              disabled={pending || name === ""}
              onClick={submit}
            >
              新建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** 共享命名空间的「添加账号」：虚线按钮，点了才出现输入框 */
function AddAccount({ environmentId, item, pending, run }: RowProps) {
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState("");

  if (!open) {
    return (
      <button
        className="h-[22px] rounded-lg border border-dashed px-2 font-medium text-xs hover:bg-accent"
        onClick={() => setOpen(true)}
        type="button"
      >
        添加账号
      </button>
    );
  }

  const submit = () =>
    run(
      () =>
        setNamespaceAccountAction({
          environmentId,
          name: item.name,
          account,
          allowed: true,
        }),
      () => {
        setOpen(false);
        setAccount("");
        toast.success("已添加");
      }
    );

  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Input
        aria-label={`要加进 ${item.name} 的账号`}
        autoFocus
        className={cn(FIELD, "h-7 w-28 text-xs")}
        onChange={(event) => setAccount(event.target.value.trim())}
        placeholder="账号"
        value={account}
      />
      <Button
        className={cn(BTN_SM, "h-7")}
        disabled={pending || account === ""}
        size="sm"
        type="submit"
        variant="outline"
      >
        添加
      </Button>
      <Button
        className={cn(BTN_SM, "h-7")}
        onClick={() => setOpen(false)}
        size="sm"
        type="button"
        variant="ghost"
      >
        取消
      </Button>
    </form>
  );
}

/** 能用这个命名空间的账号。共享命名空间可以移除、添加账号，个人命名空间不能改 */
function Accounts({ environmentId, item, pending, run }: RowProps) {
  const shared = item.kind === "shared";
  const remove = (account: string) =>
    run(
      () =>
        setNamespaceAccountAction({
          environmentId,
          name: item.name,
          account,
          allowed: false,
        }),
      () => toast.success("已移除")
    );

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {item.accounts.map((account) => (
        <Tag className="gap-1" key={account}>
          {account}
          {shared && (
            <button
              aria-label={`移除 ${account}`}
              className="-mr-[3px] text-muted-foreground text-sm leading-none hover:text-foreground"
              disabled={pending}
              onClick={() => remove(account)}
              type="button"
            >
              ×
            </button>
          )}
        </Tag>
      ))}
      {shared && (
        <AddAccount
          environmentId={environmentId}
          item={item}
          pending={pending}
          run={run}
        />
      )}
    </div>
  );
}

/** 删除：里面还有应用时不能删，只写明原因 */
function DeleteNamespace({ environmentId, item, pending, run }: RowProps) {
  if (item.apps > 0) {
    return (
      <span className="text-muted-foreground text-xs">还有应用，不能删除</span>
    );
  }

  const remove = async () => {
    const yes = await confirm({
      title: `删除命名空间 ${item.name}？`,
      description:
        item.kind === "personal"
          ? "只删除 cyclops 里的登记，不会删除集群里的命名空间。这个账号下次使用这个集群时会重新自动创建。"
          : "只删除 cyclops 里的登记，不会删除集群里的命名空间。",
      confirmText: "删除",
    });
    if (yes) {
      run(
        () => deleteNamespaceAction({ environmentId, name: item.name }),
        () => toast.success("已删除")
      );
    }
  };

  return (
    <Button
      className={cn(BTN_SM, BTN_DANGER)}
      disabled={pending}
      onClick={remove}
      size="sm"
      variant="ghost"
    >
      删除
    </Button>
  );
}

/** 「命名空间」tab */
export function NamespacesPanel({
  environmentId,
  namespaces,
}: NamespacesPanelProps) {
  const { pending, run } = useRun();

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[640px] text-[13px] text-muted-foreground">
          这个集群里由 Cyclops
          管理的命名空间。账号只能把应用装到分配给自己的命名空间里，同一个命名空间里的账号能看到并操作其中的全部应用。
        </p>
        <CreateNamespace
          environmentId={environmentId}
          pending={pending}
          run={run}
        />
      </div>
      <div className={cn(TABLE_FRAME, "mt-3")}>
        <Table className="min-w-[760px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={cn(TH, TABLE_FIRST)}>命名空间</TableHead>
              <TableHead className={TH}>类型</TableHead>
              <TableHead className={TH}>可以使用的账号</TableHead>
              <TableHead className={TH}>应用</TableHead>
              <TableHead className={cn(TH, TABLE_LAST)}>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {namespaces.map((item) => (
              <TableRow className={TABLE_ROW} key={item.name}>
                <TableCell
                  className={cn(TD, TABLE_FIRST, MONO_SM, "font-semibold")}
                >
                  {item.name}
                </TableCell>
                <TableCell className={TD}>
                  <Tag>{item.kind === "personal" ? "个人" : "共享"}</Tag>
                </TableCell>
                <TableCell className={cn(TD, "whitespace-normal")}>
                  <Accounts
                    environmentId={environmentId}
                    item={item}
                    pending={pending}
                    run={run}
                  />
                </TableCell>
                <TableCell className={TD}>{item.apps} 个</TableCell>
                <TableCell className={cn(TD, TABLE_LAST)}>
                  <DeleteNamespace
                    environmentId={environmentId}
                    item={item}
                    pending={pending}
                    run={run}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {namespaces.length === 0 && (
          <div className="border-t px-6 py-10 text-center text-muted-foreground text-sm">
            还没有命名空间。账号第一次打开应用管理时会自动得到个人命名空间。
          </div>
        )}
      </div>
      <p className="mt-2.5 text-muted-foreground text-xs">
        个人命名空间在账号第一次使用这个集群时自动创建，只属于这一个账号。共享命名空间由平台运维新建，可以添加多个账号。
      </p>
    </div>
  );
}
