"use client";

import { sealSecret } from "@repo/agent-protocol/secret";
import type { TargetRef, TargetSecrets } from "@repo/services/deploy";
import {
  Badge,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { Textarea } from "@repo/ui/components/shadcn/textarea";
import { useCallback, useEffect, useState, useTransition } from "react";

import {
  deleteTargetSecretsAction,
  getTargetSecretsAction,
  listSecretClustersAction,
  setTargetSecretsAction,
} from "@/features/deploy/action";

type SecretsPanelProps = { target: TargetRef };

type Cluster = {
  environmentId: string;
  online: boolean;
  publicKey: string | null;
  target: { release: string; namespace: string };
};

type Editing = { name: string; isNew: boolean };

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

function formatTime(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "—";
}

function statusBadge(set: boolean | null) {
  if (set === null) {
    return <Badge variant="outline">未知</Badge>;
  }
  return set ? (
    <Badge>已设置</Badge>
  ) : (
    <Badge variant="destructive">未设置</Badge>
  );
}

/**
 * 应用在这个集群上的 Secret。值在浏览器里用目标集群的公钥加密后才提交，
 * cyclops 只转发密文；录入后任何地方都不再显示值。
 */
type RemoveDialogProps = {
  environmentId: string;
  removing: string[] | "all" | null;
  onClose: () => void;
  onConfirm: (names: string[] | "all") => void;
};

/** 删除后值找不回来，先确认 */
function RemoveDialog({
  environmentId,
  removing,
  onClose,
  onConfirm,
}: RemoveDialogProps) {
  const all = removing === "all";
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open={removing !== null}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {all ? "清除全部 Secret" : `删除 ${(removing ?? []).join("、")}`}
          </DialogTitle>
          <DialogDescription>
            值只保存在集群 {environmentId} 里，删除后找不回来，只能重新录入。
            正在运行的实例不受影响，下次部署时缺少声明的变量会被拒绝。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={onClose} variant="outline">
            取消
          </Button>
          <Button
            onClick={() => {
              if (removing) {
                onConfirm(removing);
              }
              onClose();
            }}
            variant="destructive"
          >
            {all ? "清除全部" : "删除"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SecretsPanel({ target }: SecretsPanelProps) {
  const { appId, environmentId, profile } = target;
  const [pending, startTransition] = useTransition();
  const [secrets, setSecrets] = useState<TargetSecrets | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [removing, setRemoving] = useState<string[] | "all" | null>(null);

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

  const openEditor = (next: Editing) => {
    setEditing(next);
    setName(next.name);
    setValue("");
    setSelected([environmentId]);
    startTransition(async () => {
      const result = await listSecretClustersAction({ appId, profile });
      setClusters(result.success ? result.data : []);
    });
  };

  const closeEditor = () => {
    setEditing(null);
    // 值只在这个对话框打开期间存在
    setValue("");
  };

  /** 给一个集群加密并提交；返回失败原因，成功返回 null */
  const saveTo = async (cluster: Cluster): Promise<string | null> => {
    if (!cluster.publicKey) {
      return "agent 还没有上报公钥";
    }
    // 每个集群用各自的公钥、各自的目标分别加密
    const sealed = await sealSecret(
      cluster.publicKey,
      {
        envId: cluster.environmentId,
        appId,
        namespace: cluster.target.namespace,
        release: cluster.target.release,
        name,
      },
      value
    );
    const result = await setTargetSecretsAction({
      appId,
      environmentId: cluster.environmentId,
      profile,
      items: [{ name, sealed }],
    });
    if (!result.success) {
      return result.error.message;
    }
    if (cluster.environmentId === environmentId) {
      setSecrets(result.data);
    }
    return null;
  };

  const save = () => {
    const chosen = clusters.filter((cluster) =>
      selected.includes(cluster.environmentId)
    );
    startTransition(async () => {
      const failed: string[] = [];
      for (const cluster of chosen) {
        const reason = await saveTo(cluster);
        if (reason) {
          failed.push(`${cluster.environmentId}：${reason}`);
        }
      }
      if (failed.length > 0) {
        toast.error(failed.join("\n"));
        return;
      }
      toast.success(
        `已设置 ${name}（${chosen.map((cluster) => cluster.environmentId).join("、")}），重新部署后生效`
      );
      closeEditor();
    });
  };

  const remove = (names: string[] | "all") => {
    startTransition(async () => {
      const result = await deleteTargetSecretsAction({
        appId,
        environmentId,
        profile,
        names,
      });
      if (result.success) {
        setSecrets(result.data);
        toast.success(names === "all" ? "已清除全部 Secret" : "已删除");
      } else {
        toast.error(result.error.message);
      }
    });
  };

  if (error) {
    return (
      <div className="space-y-3 py-6 text-sm">
        <p className="text-destructive">{error}</p>
        <Button onClick={load} size="sm" variant="outline">
          重试
        </Button>
      </div>
    );
  }
  if (!secrets) {
    return <p className="py-6 text-muted-foreground text-sm">加载中…</p>;
  }

  const secure = typeof crypto !== "undefined" && crypto.subtle !== undefined;
  const writable = secure && secrets.online && secrets.publicKey !== null;
  const nameValid = NAME_PATTERN.test(name);

  return (
    <div className="space-y-4 pt-2">
      <div className="space-y-1 text-muted-foreground text-sm">
        <p>
          值只保存在集群 {secrets.environmentId} 里（namespace{" "}
          <span className="font-mono">{secrets.target.namespace}</span> 的
          Secret{" "}
          <span className="font-mono">
            {secrets.target.release}-cyclops-secrets
          </span>
          ）。录入时在浏览器里用这个集群的公钥加密，cyclops
          不保存值，录入后也看不到。
        </p>
        {secrets.publicKeyFingerprint && (
          <p>
            集群公钥指纹{" "}
            <span className="font-mono text-xs">
              {secrets.publicKeyFingerprint}
            </span>
          </p>
        )}
        {!secure && (
          <p className="text-destructive">
            当前页面不是 HTTPS，浏览器不提供加密接口，不能录入 Secret。
          </p>
        )}
        {!secrets.online && (
          <p className="text-destructive">
            集群不在线：不知道哪些变量已经设置，也不能录入。
          </p>
        )}
        {secrets.online && secrets.publicKey === null && (
          <p className="text-destructive">
            这个集群的 agent 还没有上报公钥（需要升级 agent），不能录入。
          </p>
        )}
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>变量</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>最后修改</TableHead>
            <TableHead>修改人</TableHead>
            <TableHead className="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {secrets.entries.length === 0 && (
            <TableRow>
              <TableCell className="text-muted-foreground" colSpan={5}>
                这个应用没有在 .cyclops/cyclops.yaml 的 secrets
                里声明变量，集群里也没有设置过。
              </TableCell>
            </TableRow>
          )}
          {secrets.entries.map((entry) => (
            <TableRow key={entry.name}>
              <TableCell className="font-mono">
                {entry.name}
                {!entry.declared && (
                  <span className="ml-2 font-sans text-muted-foreground text-xs">
                    最新版本没有声明
                  </span>
                )}
              </TableCell>
              <TableCell>{statusBadge(entry.set)}</TableCell>
              <TableCell>{formatTime(entry.updatedAt)}</TableCell>
              <TableCell>{entry.updatedBy ?? "—"}</TableCell>
              <TableCell className="space-x-2 text-right">
                <Button
                  disabled={pending || !writable}
                  onClick={() => openEditor({ name: entry.name, isNew: false })}
                  size="sm"
                  variant="outline"
                >
                  {entry.set ? "修改" : "设置"}
                </Button>
                <Button
                  disabled={pending || !secrets.online || entry.set !== true}
                  onClick={() => setRemoving([entry.name])}
                  size="sm"
                  variant="outline"
                >
                  删除
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <div className="flex items-center gap-2">
        <Button
          disabled={pending || !writable}
          onClick={() => openEditor({ name: "", isNew: true })}
          size="sm"
          variant="outline"
        >
          添加变量
        </Button>
        <Button
          disabled={
            pending ||
            !secrets.online ||
            !secrets.entries.some((entry) => entry.set)
          }
          onClick={() => setRemoving("all")}
          size="sm"
          variant="outline"
        >
          清除全部
        </Button>
        <Button disabled={pending} onClick={load} size="sm" variant="ghost">
          刷新
        </Button>
        <span className="text-muted-foreground text-xs">
          卸载应用不会删除这里的 Secret；修改后要重新部署才生效
        </span>
      </div>

      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            closeEditor();
          }
        }}
        open={editing !== null}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing?.isNew ? "添加 Secret" : `设置 ${editing?.name}`}
            </DialogTitle>
            <DialogDescription>
              值在浏览器里加密后提交，提交后不能再查看，只能覆盖。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {editing?.isNew && (
              <div className="grid gap-2">
                <Label htmlFor="secret-name">变量名</Label>
                <Input
                  autoComplete="off"
                  id="secret-name"
                  onChange={(event) => setName(event.target.value)}
                  placeholder="DATABASE_URL"
                  value={name}
                />
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="secret-value">值</Label>
              <Textarea
                autoComplete="off"
                className="font-mono"
                id="secret-value"
                onChange={(event) => setValue(event.target.value)}
                rows={4}
                spellCheck={false}
                value={value}
              />
            </div>
            <fieldset className="grid gap-2 text-sm">
              <legend className="mb-1 font-medium">写入哪些集群</legend>
              {clusters.map((cluster) => {
                const usable = cluster.online && cluster.publicKey !== null;
                return (
                  <label
                    className="flex items-center gap-2"
                    key={cluster.environmentId}
                  >
                    <input
                      checked={selected.includes(cluster.environmentId)}
                      disabled={
                        !usable || cluster.environmentId === environmentId
                      }
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked
                            ? [...current, cluster.environmentId]
                            : current.filter(
                                (id) => id !== cluster.environmentId
                              )
                        )
                      }
                      type="checkbox"
                    />
                    {cluster.environmentId}
                    <span className="text-muted-foreground text-xs">
                      {usable
                        ? `${cluster.target.namespace}/${cluster.target.release}`
                        : "离线或没有公钥"}
                    </span>
                  </label>
                );
              })}
              <span className="text-muted-foreground text-xs">
                每个集群用它自己的公钥分别加密。
              </span>
            </fieldset>
          </div>
          <DialogFooter>
            <Button
              disabled={pending || !nameValid || value === ""}
              onClick={save}
            >
              {pending ? "提交中…" : "加密并保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RemoveDialog
        environmentId={environmentId}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        removing={removing}
      />
    </div>
  );
}
