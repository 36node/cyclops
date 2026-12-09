"use client";

import type {
  ClusterNamespaceSummary,
  ClusterPatternSummary,
} from "@repo/services/deploy";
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
  createNamespacePatternAction,
  deleteNamespaceAction,
  deleteNamespacePatternAction,
  setNamespaceAccountAction,
  setPatternAccountAction,
} from "@/features/apps/action";
import { BTN, BTN_DANGER, BTN_SM, MONO_SM, useRun } from "@/features/clusters";

type Run = ReturnType<typeof useRun>["run"];

type NamespacesPanelProps = {
  environmentId: string;
  namespaces: ClusterNamespaceSummary[];
  patterns: ClusterPatternSummary[];
};

type RowProps = {
  environmentId: string;
  item: ClusterNamespaceSummary;
  pending: boolean;
  run: Run;
};

/** 名称以 * 结尾的是模式（ADR-0011） */
const isPattern = (name: string) => name.endsWith("*");

/** 「新建命名空间」按钮和它的对话框 */
function CreateNamespace({
  environmentId,
  pending,
  run,
}: Omit<RowProps, "item">) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");

  const pattern = isPattern(name);
  const submit = () =>
    run(
      () =>
        pattern
          ? createNamespacePatternAction({ environmentId, pattern: name })
          : createNamespaceAction({ environmentId, name }),
      () => {
        setOpen(false);
        setName("");
        toast.success(pattern ? "已新建模式" : "已新建命名空间");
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
              新建的是共享命名空间，建好后再把账号加进去。名称写成「前缀*」（如
              my-app-pr-*）就是模式：模式的账号第一次部署到匹配的命名空间时自动登记它，用来给每个
              PR 一个命名空间。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="namespace-name">名称</Label>
            <Input
              className={cn(FIELD, "font-mono")}
              id="namespace-name"
              onChange={(event) => setName(event.target.value.trim())}
              placeholder="如 team-data 或 my-app-pr-*"
              value={name}
            />
          </div>
          <DialogFooter>
            <Button
              className={BTN}
              disabled={pending || name === ""}
              onClick={submit}
            >
              {pattern ? "新建模式" : "新建"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type AccountsProps = {
  /** 命名空间名或模式，只用在提示里 */
  label: string;
  accounts: string[];
  /** 共享命名空间和模式可以改；个人的和派生的不能 */
  editable: boolean;
  pending: boolean;
  /** 成功后调用 onDone */
  setAccount: (account: string, allowed: boolean, onDone?: () => void) => void;
};

/** 「添加账号」：虚线按钮，点了才出现输入框 */
function AddAccount({
  label,
  pending,
  setAccount: save,
}: Pick<AccountsProps, "label" | "pending" | "setAccount">) {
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
    save(account, true, () => {
      setOpen(false);
      setAccount("");
    });

  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Input
        aria-label={`要加进 ${label} 的账号`}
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

/** 能用的账号。共享命名空间和模式可以移除、添加账号，个人的和派生的不能改 */
function Accounts({
  label,
  accounts,
  editable,
  pending,
  setAccount,
}: AccountsProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {accounts.map((account) => (
        <Tag className="gap-1" key={account}>
          {account}
          {editable && (
            <button
              aria-label={`移除 ${account}`}
              className="-mr-[3px] text-muted-foreground text-sm leading-none hover:text-foreground"
              disabled={pending}
              onClick={() => setAccount(account, false)}
              type="button"
            >
              ×
            </button>
          )}
        </Tag>
      ))}
      {editable && (
        <AddAccount label={label} pending={pending} setAccount={setAccount} />
      )}
    </div>
  );
}

function NamespaceAccounts({ environmentId, item, pending, run }: RowProps) {
  return (
    <Accounts
      accounts={item.accounts}
      editable={item.kind === "shared" && item.pattern === null}
      label={item.name}
      pending={pending}
      setAccount={(account, allowed, onDone) =>
        run(
          () =>
            setNamespaceAccountAction({
              environmentId,
              name: item.name,
              account,
              allowed,
            }),
          () => {
            toast.success(allowed ? "已添加" : "已移除");
            onDone?.();
          }
        )
      }
    />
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
    const descriptions = {
      personal:
        "只删除 cyclops 里的登记，不会删除集群里的命名空间。这个账号下次使用这个集群时会重新自动创建。",
      shared: "只删除 cyclops 里的登记，不会删除集群里的命名空间。",
      derived:
        "会同时删除集群里的这个命名空间和里面的全部资源（包括数据卷），不能恢复。",
    };
    const yes = await confirm({
      title: `删除命名空间 ${item.name}？`,
      description: descriptions[item.pattern ? "derived" : item.kind],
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

function NamespaceKind({ item }: { item: ClusterNamespaceSummary }) {
  if (item.pattern) {
    return <Tag className={MONO_SM}>来自 {item.pattern}</Tag>;
  }
  return <Tag>{item.kind === "personal" ? "个人" : "共享"}</Tag>;
}

/** 模式：账号可以改；还有派生的命名空间时不能删 */
function Patterns({
  environmentId,
  patterns,
  pending,
  run,
}: {
  environmentId: string;
  patterns: ClusterPatternSummary[];
  pending: boolean;
  run: Run;
}) {
  if (patterns.length === 0) {
    return null;
  }
  const remove = async (item: ClusterPatternSummary) => {
    const yes = await confirm({
      title: `删除模式 ${item.pattern}？`,
      description: "删除后匹配它的命名空间不再自动登记。",
      confirmText: "删除",
    });
    if (yes) {
      run(
        () =>
          deleteNamespacePatternAction({
            environmentId,
            pattern: item.pattern,
          }),
        () => toast.success("已删除")
      );
    }
  };

  return (
    <div className={cn(TABLE_FRAME, "mt-3")}>
      <Table className="min-w-[760px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(TH, TABLE_FIRST)}>模式</TableHead>
            <TableHead className={TH}>可以使用的账号</TableHead>
            <TableHead className={TH}>已登记的命名空间</TableHead>
            <TableHead className={cn(TH, TABLE_LAST)}>操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {patterns.map((item) => (
            <TableRow className={TABLE_ROW} key={item.prefix}>
              <TableCell
                className={cn(TD, TABLE_FIRST, MONO_SM, "font-semibold")}
              >
                {item.pattern}
              </TableCell>
              <TableCell className={cn(TD, "whitespace-normal")}>
                <Accounts
                  accounts={item.accounts}
                  editable
                  label={item.pattern}
                  pending={pending}
                  setAccount={(account, allowed, onDone) =>
                    run(
                      () =>
                        setPatternAccountAction({
                          environmentId,
                          pattern: item.pattern,
                          account,
                          allowed,
                        }),
                      () => {
                        toast.success(allowed ? "已添加" : "已移除");
                        onDone?.();
                      }
                    )
                  }
                />
              </TableCell>
              <TableCell className={TD}>{item.namespaces} 个</TableCell>
              <TableCell className={cn(TD, TABLE_LAST)}>
                {item.namespaces > 0 || item.templates > 0 ? (
                  <span className="text-muted-foreground text-xs">
                    {item.namespaces > 0
                      ? "还有命名空间，不能删除"
                      : "还有模板，先在「凭证与 Secrets」里删掉"}
                  </span>
                ) : (
                  <Button
                    className={cn(BTN_SM, BTN_DANGER)}
                    disabled={pending}
                    onClick={() => remove(item)}
                    size="sm"
                    variant="ghost"
                  >
                    删除
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** 「命名空间」tab */
export function NamespacesPanel({
  environmentId,
  namespaces,
  patterns,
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
      <Patterns
        environmentId={environmentId}
        patterns={patterns}
        pending={pending}
        run={run}
      />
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
                  <NamespaceKind item={item} />
                </TableCell>
                <TableCell className={cn(TD, "whitespace-normal")}>
                  <NamespaceAccounts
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
        个人命名空间在账号第一次使用这个集群时自动创建，只属于这一个账号。共享命名空间由管理员新建，可以添加多个账号。模式（如
        my-app-pr-*）的账号第一次部署到匹配的命名空间时，这个命名空间自动登记，账号跟着模式走；删除它会连集群里的命名空间一起删。
      </p>
    </div>
  );
}
