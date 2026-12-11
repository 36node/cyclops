"use client";

import type { listAccountRegistry } from "@repo/services/deploy";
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
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import {
  FIELD,
  PAGE_TITLE,
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_LAST,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { formatTime } from "@/features/apps";
import { BTN_DANGER, BTN_SM } from "@/features/clusters";
import { removeRegistryAction, saveRegistryAction } from "./registry-action";

type Data = Awaited<ReturnType<typeof listAccountRegistry>>;
type Credential = Data["credentials"][number];

function CredentialDialog({ entry }: { entry?: Credential }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [pending, startTransition] = useTransition();
  const title = entry ? "重新设置凭证" : "添加仓库凭证";
  const fieldId = useId();

  return (
    <Dialog
      onOpenChange={(next) => {
        if (pending) {
          return;
        }
        setOpen(next);
        setPassword("");
        if (next) {
          setHost(entry?.host ?? "");
          setUser(entry?.username ?? "");
        }
      }}
      open={open}
    >
      <DialogTrigger asChild>
        <Button
          className={BTN_SM}
          size="sm"
          variant={entry ? "ghost" : "default"}
        >
          {entry ? "重新设置" : title}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending) {
              return;
            }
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
              setOpen(false);
              toast.success("已保存，所属命名空间将同步更新");
              router.refresh();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              凭证保存到当前账号，并同步到该账号名下的命名空间。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={`${fieldId}-host`}>仓库地址</Label>
            <Input
              className={cn(FIELD, "font-mono")}
              id={`${fieldId}-host`}
              onChange={(event) => setHost(event.target.value)}
              placeholder="harbor.example.com"
              readOnly={Boolean(entry)}
              required
              value={host}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${fieldId}-user`}>用户名</Label>
            <Input
              className={FIELD}
              id={`${fieldId}-user`}
              onChange={(event) => setUser(event.target.value)}
              required
              value={user}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${fieldId}-password`}>密码或令牌</Label>
            <Input
              autoComplete="new-password"
              className={FIELD}
              id={`${fieldId}-password`}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </div>
          <DialogFooter>
            <Button disabled={pending} type="submit">
              保存凭证
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SyncStatus({ entry }: { entry: Data["namespaces"][number] }) {
  if (entry.registryMigrationPending) {
    return <Tag tone="warn">待管理员确认迁移</Tag>;
  }
  if (entry.registryError) {
    return (
      <div className="space-y-1 whitespace-normal">
        <Tag tone="bad">同步失败</Tag>
        <p className="break-all text-muted-foreground text-xs">
          {entry.registryError}
        </p>
      </div>
    );
  }
  return entry.registryVersion === entry.registrySyncedVersion ? (
    <Tag tone="ok">已同步</Tag>
  ) : (
    <Tag tone="warn">待同步</Tag>
  );
}

export function RegistryBoard({
  username,
  data,
}: {
  username: string;
  data: Data;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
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
      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className={PAGE_TITLE}>仓库凭证</h1>
            <p className="mt-1 max-w-[640px] text-muted-foreground text-sm">
              账号 {username}{" "}
              的凭证会同步到其名下的命名空间。公开仓库无需添加凭证。
            </p>
          </div>
          <CredentialDialog />
        </div>
        <div className={TABLE_FRAME}>
          <Table className="min-w-[600px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={cn(TH, TABLE_FIRST)}>仓库地址</TableHead>
                <TableHead className={TH}>用户名</TableHead>
                <TableHead className={TH}>最后修改</TableHead>
                <TableHead className={cn(TH, TABLE_LAST)}>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.credentials.map((entry) => (
                <TableRow className={TABLE_ROW} key={entry.id}>
                  <TableCell
                    className={cn(
                      TD,
                      TABLE_FIRST,
                      "font-mono font-semibold text-[13px]"
                    )}
                  >
                    {entry.host}
                  </TableCell>
                  <TableCell className={cn(TD, "font-mono text-[13px]")}>
                    {entry.username}
                  </TableCell>
                  <TableCell className={cn(TD, "text-muted-foreground")}>
                    {formatTime(entry.updatedAt)}
                  </TableCell>
                  <TableCell className={cn(TD, TABLE_LAST)}>
                    <CredentialDialog entry={entry} />
                    <Button
                      className={cn(BTN_SM, BTN_DANGER)}
                      disabled={pending}
                      onClick={() => remove(entry.host)}
                      variant="ghost"
                    >
                      删除
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {data.credentials.length === 0 && (
                <TableRow>
                  <TableCell
                    className="py-8 text-center text-muted-foreground"
                    colSpan={4}
                  >
                    尚未添加仓库凭证
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-[15px]">命名空间同步状态</h2>
          <Button
            className={BTN_SM}
            onClick={() => router.refresh()}
            variant="outline"
          >
            刷新状态
          </Button>
        </div>
        <div className={TABLE_FRAME}>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={cn(TH, TABLE_FIRST)}>集群</TableHead>
                <TableHead className={TH}>命名空间</TableHead>
                <TableHead className={TH}>同步状态</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.namespaces.map((entry) => (
                <TableRow
                  className={TABLE_ROW}
                  key={`${entry.environmentId}/${entry.name}`}
                >
                  <TableCell
                    className={cn(TD, TABLE_FIRST, "font-mono text-[13px]")}
                  >
                    {entry.environmentId}
                  </TableCell>
                  <TableCell className={cn(TD, "font-mono text-[13px]")}>
                    {entry.name}
                  </TableCell>
                  <TableCell className={TD}>
                    <SyncStatus entry={entry} />
                  </TableCell>
                </TableRow>
              ))}
              {data.namespaces.length === 0 && (
                <TableRow>
                  <TableCell
                    className="py-8 text-center text-muted-foreground"
                    colSpan={3}
                  >
                    目前没有归属于你的命名空间
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}
