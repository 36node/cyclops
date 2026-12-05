"use client";

import { sealSecret } from "@repo/agent-protocol/secret";
import type {
  AppDetail,
  TargetRef,
  TargetSecretEntry,
  TargetSecrets,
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
import { Textarea } from "@repo/ui/components/shadcn/textarea";
import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";

import {
  TABLE_FIRST,
  TABLE_LAST,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { formatTime } from "@/features/apps";
import {
  deleteTargetSecretsAction,
  getTargetSecretsAction,
  setTargetSecretsAction,
} from "@/features/deploy/action";

const APP_PROFILE = "default";
const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const SMALL = "h-[30px] rounded-lg px-2.5 text-[13px]";

type Editing = { name: string; isNew: boolean };

function StatusTag({ set }: { set: boolean | null }) {
  if (set === null) {
    return <Tag>未知</Tag>;
  }
  return set ? <Tag tone="ok">已设置</Tag> : <Tag tone="bad">未设置</Tag>;
}

/** 为什么现在不能录入；能录入时返回 null */
function blockedReason(secrets: TargetSecrets, secure: boolean): string | null {
  if (!secure) {
    return "当前页面不是 HTTPS，浏览器不提供加密接口，不能录入。";
  }
  if (!secrets.online) {
    return "集群不在线：不知道哪些已经设置，也不能录入。";
  }
  if (secrets.publicKey === null) {
    return "这个集群的 agent 还没有上报公钥（需要升级 agent），不能录入。";
  }
  return null;
}

function SecretDialog({
  editing,
  busy,
  onClose,
  onSave,
}: {
  editing: Editing | null;
  busy: boolean;
  onClose: () => void;
  onSave: (name: string, value: string) => void;
}) {
  const [name, setName] = useState("");
  // 值只在这个对话框打开期间存在
  const [value, setValue] = useState("");
  useEffect(() => {
    setName(editing?.name ?? "");
    setValue("");
  }, [editing]);

  return (
    <Dialog onOpenChange={(open) => !open && onClose()} open={editing !== null}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {editing?.isNew ? "添加 Secret" : `重新设置 ${editing?.name}`}
          </DialogTitle>
          <DialogDescription>
            值在浏览器里用集群公钥加密后提交，提交后不能再查看，只能覆盖。重新部署后生效。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {editing?.isNew && (
            <div className="grid gap-2">
              <Label htmlFor="app-secret-name">名称</Label>
              <Input
                autoComplete="off"
                className="font-mono"
                id="app-secret-name"
                onChange={(event) => setName(event.target.value)}
                placeholder="DATABASE_URL"
                value={name}
              />
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor="app-secret-value">值</Label>
            <Textarea
              autoComplete="off"
              className="font-mono"
              id="app-secret-value"
              onChange={(event) => setValue(event.target.value)}
              rows={4}
              spellCheck={false}
              value={value}
            />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={onClose} variant="outline">
            取消
          </Button>
          <Button
            disabled={busy || !NAME_PATTERN.test(name) || value === ""}
            onClick={() => onSave(name, value)}
          >
            {busy ? "提交中…" : "加密并保存"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SecretsTable({
  entries,
  busy,
  writable,
  online,
  onEdit,
  onRemove,
}: {
  entries: TargetSecretEntry[];
  busy: boolean;
  writable: boolean;
  online: boolean;
  onEdit: (name: string) => void;
  onRemove: (name: string) => void;
}) {
  return (
    <Table className="min-w-[640px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(TH, TABLE_FIRST)}>名称</TableHead>
          <TableHead className={TH}>状态</TableHead>
          <TableHead className={TH}>最后修改</TableHead>
          <TableHead className={TH}>修改人</TableHead>
          <TableHead className={cn(TH, TABLE_LAST)}>操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.length === 0 && (
          <TableRow className="hover:bg-transparent">
            <TableCell
              className={cn(TD, TABLE_FIRST, "text-muted-foreground")}
              colSpan={5}
            >
              还没有 Secret。点右上角的「添加」录入第一个。
            </TableCell>
          </TableRow>
        )}
        {entries.map((entry) => (
          <TableRow className={TABLE_ROW} key={entry.name}>
            <TableCell className={cn(TD, TABLE_FIRST, "font-mono text-[13px]")}>
              {entry.name}
            </TableCell>
            <TableCell className={TD}>
              <StatusTag set={entry.set} />
            </TableCell>
            <TableCell className={TD}>{formatTime(entry.updatedAt)}</TableCell>
            <TableCell className={TD}>{entry.updatedBy ?? "—"}</TableCell>
            <TableCell className={cn(TD, TABLE_LAST)}>
              <Button
                className={SMALL}
                disabled={busy || !writable}
                onClick={() => onEdit(entry.name)}
                variant="ghost"
              >
                {entry.set === false ? "设置" : "重新设置"}
              </Button>
              <Button
                className={cn(
                  SMALL,
                  "text-red-700 hover:text-red-700 dark:text-red-400 dark:hover:text-red-400"
                )}
                disabled={busy || !online || entry.set !== true}
                onClick={() => onRemove(entry.name)}
                variant="ghost"
              >
                删除
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Intro({ release }: { release: string }) {
  return (
    <p className="mt-1.5 max-w-[820px] text-[13px] text-muted-foreground leading-5">
      值用集群公钥加密后直接写进集群，这里不保存也看不到值。只给这个应用用，全部存在
      Secret{" "}
      <span className="font-mono text-foreground">
        {release}-cyclops-secrets
      </span>{" "}
      里；部署时 cyclops 把这个名字填进 values 的{" "}
      <span className="font-mono">cyclops.secretName</span>，chart
      按它引用。改了以后要重新部署才生效。多个应用共用的放到{" "}
      <Link className="text-foreground underline" href="/secrets?tab=shared">
        凭证与 Secrets
      </Link>
      。
    </p>
  );
}

/** 读这个应用的 Secret 名字和状态（不含值） */
function useAppSecrets(ref: TargetRef) {
  const { appId, environmentId, profile } = ref;
  const [pending, startTransition] = useTransition();
  const [secrets, setSecrets] = useState<TargetSecrets | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    startTransition(async () => {
      const result = await getTargetSecretsAction({
        appId,
        environmentId,
        profile,
      });
      if (result.success) {
        setSecrets(result.data);
        setError(null);
      } else {
        setError(result.error.message);
      }
    });
  }, [appId, environmentId, profile]);

  useEffect(() => {
    load();
  }, [load]);

  return { secrets, setSecrets, error, load, pending, startTransition };
}

/**
 * 应用自己的 Secrets：只写它所在的那一个集群。值在浏览器里用集群的公钥加密后才提交，
 * cyclops 只转发密文；录入后任何地方都不再显示值。
 */
export function AppSecretsCard({ app }: { app: AppDetail }) {
  const ref: TargetRef = {
    appId: app.key,
    environmentId: app.environmentId,
    profile: APP_PROFILE,
  };
  const { secrets, setSecrets, error, load, pending, startTransition } =
    useAppSecrets(ref);
  const [editing, setEditing] = useState<Editing | null>(null);

  const secure = typeof crypto !== "undefined" && crypto.subtle !== undefined;
  const blocked = secrets ? blockedReason(secrets, secure) : null;
  const writable = secrets !== null && blocked === null;

  const save = (name: string, value: string) => {
    if (!secrets?.publicKey) {
      return;
    }
    const { publicKey, target } = secrets;
    startTransition(async () => {
      const sealed = await sealSecret(
        publicKey,
        {
          envId: ref.environmentId,
          appId: ref.appId,
          namespace: target.namespace,
          release: target.release,
          name,
        },
        value
      );
      const result = await setTargetSecretsAction({
        ...ref,
        items: [{ name, sealed }],
      });
      if (result.success) {
        setSecrets(result.data);
        setEditing(null);
        toast.success(`已设置 ${name}，重新部署后生效`);
      } else {
        toast.error(result.error.message);
      }
    });
  };

  const remove = async (name: string) => {
    const yes = await confirm({
      title: `删除 ${name}？`,
      description:
        "值只保存在集群里，删除后找不回来，只能重新录入。正在运行的实例不受影响，重新部署后生效。",
      confirmText: "删除",
    });
    if (!yes) {
      return;
    }
    startTransition(async () => {
      const result = await deleteTargetSecretsAction({ ...ref, names: [name] });
      if (result.success) {
        setSecrets(result.data);
        toast.success("已删除");
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <section className="rounded-[10px] border">
      <div className="p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-[15px]">Secrets</h2>
          <Button
            className={SMALL}
            disabled={pending || !writable}
            onClick={() => setEditing({ name: "", isNew: true })}
            variant="outline"
          >
            添加
          </Button>
        </div>
        <Intro release={app.release} />
        {blocked && (
          <p className="mt-2 text-[13px] text-destructive">{blocked}</p>
        )}
        {error && (
          <div className="mt-3 flex items-center gap-3 text-sm">
            <span className="text-destructive">{error}</span>
            <Button className={SMALL} onClick={load} variant="outline">
              重试
            </Button>
          </div>
        )}
        {!(secrets || error) && (
          <p className="mt-3 text-muted-foreground text-sm">加载中…</p>
        )}
      </div>
      {secrets && (
        <SecretsTable
          busy={pending}
          entries={secrets.entries}
          onEdit={(name) => setEditing({ name, isNew: false })}
          online={secrets.online}
          onRemove={remove}
          writable={writable}
        />
      )}
      <SecretDialog
        busy={pending}
        editing={editing}
        onClose={() => setEditing(null)}
        onSave={save}
      />
    </section>
  );
}
