"use client";

import type { ClusterNamespaceSummary } from "@repo/services/deploy";
import { Badge, Button, confirm, Input, toast } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  createNamespaceAction,
  deleteNamespaceAction,
  setNamespaceAccountAction,
} from "@/features/apps/action";

type NamespacesPanelProps = {
  environmentId: string;
  namespaces: ClusterNamespaceSummary[];
};

type Outcome = { success: boolean; error?: { message: string } };

export function NamespacesPanel({
  environmentId,
  namespaces,
}: NamespacesPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [accounts, setAccounts] = useState<Record<string, string>>({});

  const run = (action: () => Promise<Outcome>, done: string) =>
    startTransition(async () => {
      const result = await action();
      if (result.success) {
        toast.success(done);
        router.refresh();
      } else {
        toast.error(result.error?.message ?? "操作失败");
      }
    });

  return (
    <section className="rounded-lg border">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b p-5">
        <div>
          <h2 className="font-semibold">命名空间</h2>
          <p className="mt-1 text-muted-foreground text-sm">
            应用按命名空间隔离：能用一个命名空间的账号，能看到并操作里面的全部应用。每个账号自动有一个个人命名空间（u-
            开头）；共享命名空间在这里建，再把账号加进去。
          </p>
        </div>
        <div className="flex gap-2">
          <Input
            aria-label="新命名空间的名称"
            className="w-48 font-mono"
            onChange={(event) => setName(event.target.value.trim())}
            placeholder="如 team-data"
            value={name}
          />
          <Button
            disabled={pending || name === ""}
            onClick={() =>
              run(async () => {
                const result = await createNamespaceAction({
                  environmentId,
                  name,
                });
                if (result.success) {
                  setName("");
                }
                return result;
              }, "已新建命名空间")
            }
          >
            新建
          </Button>
        </div>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>命名空间</TableHead>
            <TableHead>类型</TableHead>
            <TableHead>能用的账号</TableHead>
            <TableHead>应用</TableHead>
            <TableHead className="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {namespaces.map((item) => (
            <TableRow key={item.name}>
              <TableCell className="font-mono">{item.name}</TableCell>
              <TableCell>
                <Badge variant="secondary">
                  {item.kind === "personal" ? "个人" : "共享"}
                </Badge>
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1.5">
                  {item.accounts.map((account) => (
                    <Badge key={account} variant="outline">
                      {account}
                      {item.kind === "shared" && (
                        <button
                          aria-label={`把 ${account} 从 ${item.name} 移除`}
                          className="ml-1"
                          disabled={pending}
                          onClick={() =>
                            run(
                              () =>
                                setNamespaceAccountAction({
                                  environmentId,
                                  name: item.name,
                                  account,
                                  allowed: false,
                                }),
                              "已移除"
                            )
                          }
                          type="button"
                        >
                          <XIcon className="size-3" />
                        </button>
                      )}
                    </Badge>
                  ))}
                  {item.kind === "shared" && (
                    <>
                      <Input
                        aria-label={`要加进 ${item.name} 的账号`}
                        className="h-7 w-28"
                        onChange={(event) =>
                          setAccounts({
                            ...accounts,
                            [item.name]: event.target.value.trim(),
                          })
                        }
                        placeholder="账号"
                        value={accounts[item.name] ?? ""}
                      />
                      <Button
                        disabled={pending || !accounts[item.name]}
                        onClick={() =>
                          run(async () => {
                            const result = await setNamespaceAccountAction({
                              environmentId,
                              name: item.name,
                              account: accounts[item.name] ?? "",
                              allowed: true,
                            });
                            if (result.success) {
                              setAccounts({ ...accounts, [item.name]: "" });
                            }
                            return result;
                          }, "已添加")
                        }
                        size="sm"
                        variant="outline"
                      >
                        添加
                      </Button>
                    </>
                  )}
                </div>
              </TableCell>
              <TableCell>{item.apps}</TableCell>
              <TableCell className="text-right">
                {item.kind === "shared" && (
                  <Button
                    disabled={pending || item.apps > 0}
                    onClick={async () => {
                      const yes = await confirm({
                        title: `删除命名空间 ${item.name}？`,
                        description:
                          "只删除 cyclops 里的登记，不会删除集群里的命名空间。",
                        confirmText: "删除",
                      });
                      if (yes) {
                        run(
                          () =>
                            deleteNamespaceAction({
                              environmentId,
                              name: item.name,
                            }),
                          "已删除"
                        );
                      }
                    }}
                    size="sm"
                    title={item.apps > 0 ? "里面还有应用，不能删" : undefined}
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
      {namespaces.length === 0 && (
        <div className="px-6 py-10 text-center text-muted-foreground text-sm">
          还没有命名空间。账号第一次打开应用管理时会自动得到个人命名空间。
        </div>
      )}
    </section>
  );
}
