"use client";

import {
  REGISTRY_SECRET_NAME,
  registryCredentialContext,
  SHARED_SECRET_NAME,
  sharedSecretContext,
} from "@repo/agent-protocol/namespace";
import { sealSecret } from "@repo/agent-protocol/secret";
import type {
  NamespaceSecretsView,
  UsableNamespace,
} from "@repo/services/deploy";
import {
  Badge,
  Button,
  confirm,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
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
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import {
  deleteRegistryCredentialAction,
  deleteSharedSecretAction,
  getNamespaceSecretsAction,
  setRegistryCredentialAction,
  setSharedSecretsAction,
} from "@/features/secrets/action";

type TabValue = "registry" | "shared";

type SecretsBoardProps = {
  namespaces: UsableNamespace[];
  initialScope: string;
  initialTab: TabValue;
};

/** 正在录入的东西。name 为空表示新增；重新设置时名字不能改 */
type Editing = { kind: TabValue; name: string; username: string };

const HOST_PATTERN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/;
const USERNAME_PATTERN = /^[^\s:]+$/;
const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

function formatTime(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "—";
}

function StatusBadge({ set }: { set: boolean | null }) {
  if (set === null) {
    return <Badge variant="outline">未知</Badge>;
  }
  return set ? (
    <Badge variant="secondary">已设置</Badge>
  ) : (
    <Badge variant="destructive">集群里没有</Badge>
  );
}

function UsedBy({ apps }: { apps: { id: string; name: string }[] }) {
  if (apps.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span className="flex flex-wrap gap-x-2 gap-y-1">
      {apps.map((app) => (
        <Link className="underline" href={`/apps/${app.id}`} key={app.id}>
          {app.name}
        </Link>
      ))}
    </span>
  );
}

function validate(editing: Editing, name: string, username: string) {
  if (editing.kind === "shared") {
    return NAME_PATTERN.test(name)
      ? null
      : "名称只能包含字母、数字和下划线，且不能以数字开头";
  }
  if (!HOST_PATTERN.test(name)) {
    return "仓库地址只填主机名，可以带端口，如 ghcr.io";
  }
  return USERNAME_PATTERN.test(username)
    ? null
    : "用户名不能为空，不能有空白和冒号";
}

type EditDialogProps = {
  editing: Editing | null;
  view: NamespaceSecretsView | null;
  onClose: () => void;
  onSaved: (view: NamespaceSecretsView) => void;
};

/** 录入一个值：在浏览器里用这个集群的公钥加密后才提交 */
function EditDialog({ editing, view, onClose, onSaved }: EditDialogProps) {
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [value, setValue] = useState("");

  useEffect(() => {
    setName(editing?.name ?? "");
    setUsername(editing?.username ?? "");
    setValue("");
  }, [editing]);

  if (!(editing && view)) {
    return null;
  }
  const registry = editing.kind === "registry";
  const isNew = editing.name === "";
  const scope = {
    environmentId: view.environmentId,
    namespace: view.namespace,
  };

  const submit = () => {
    const target = registry ? name.trim().toLowerCase() : name.trim();
    const user = username.trim();
    const problem = validate(editing, target, user);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (!value) {
      toast.error(registry ? "密码不能为空" : "值不能为空");
      return;
    }
    if (!view.publicKey) {
      toast.error("这个集群还没有上报公钥，不能录入");
      return;
    }
    const publicKey = view.publicKey;
    startTransition(async () => {
      const result = registry
        ? await setRegistryCredentialAction({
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
              value
            ),
          })
        : await setSharedSecretsAction({
            scope,
            items: [
              {
                name: target,
                sealed: await sealSecret(
                  publicKey,
                  sharedSecretContext(
                    scope.environmentId,
                    scope.namespace,
                    target
                  ),
                  value
                ),
              },
            ],
          });
      setValue("");
      if (result.success) {
        toast.success(`已保存 ${target}`);
        onSaved(result.data);
        onClose();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  const noun = registry ? "仓库凭证" : "Secret";
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isNew ? `添加${noun}` : `重新设置 ${editing.name}`}
          </DialogTitle>
          <DialogDescription>
            值在浏览器里用集群 {scope.environmentId}{" "}
            的公钥加密后提交，只保存在这个集群的命名空间 {scope.namespace}{" "}
            里。提交后不能再查看，只能覆盖。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ns-secret-name">
              {registry ? "仓库地址" : "名称"}
            </Label>
            <Input
              autoComplete="off"
              className="font-mono"
              disabled={!isNew}
              id="ns-secret-name"
              onChange={(event) => setName(event.target.value)}
              placeholder={registry ? "ghcr.io" : "SENTRY_DSN"}
              value={name}
            />
            {registry && (
              <p className="text-muted-foreground text-xs">
                只填主机名，可以带端口；和 chart 地址里 oci://
                后面的第一段完全相同才会用上。
              </p>
            )}
          </div>
          {registry && (
            <div className="space-y-2">
              <Label htmlFor="ns-secret-username">用户名</Label>
              <Input
                autoComplete="off"
                className="font-mono"
                id="ns-secret-username"
                onChange={(event) => setUsername(event.target.value)}
                value={username}
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="ns-secret-value">
              {registry ? "密码或访问令牌" : "值"}
            </Label>
            {registry ? (
              <Input
                autoComplete="new-password"
                className="font-mono"
                id="ns-secret-value"
                onChange={(event) => setValue(event.target.value)}
                type="password"
                value={value}
              />
            ) : (
              <Textarea
                autoComplete="off"
                className="font-mono"
                id="ns-secret-value"
                onChange={(event) => setValue(event.target.value)}
                rows={3}
                spellCheck={false}
                value={value}
              />
            )}
          </div>
        </div>
        <DialogFooter>
          <Button disabled={pending} onClick={onClose} variant="outline">
            取消
          </Button>
          <Button disabled={pending} onClick={submit}>
            加密并保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type RowActionsProps = {
  disabled: boolean;
  onReset: () => void;
  onDelete: () => void;
};

function RowActions({ disabled, onReset, onDelete }: RowActionsProps) {
  return (
    <span className="flex justify-end gap-1">
      <Button disabled={disabled} onClick={onReset} size="sm" variant="ghost">
        重新设置
      </Button>
      <Button
        className="text-destructive"
        disabled={disabled}
        onClick={onDelete}
        size="sm"
        variant="ghost"
      >
        删除
      </Button>
    </span>
  );
}

function EmptyRow({ columns, text }: { columns: number; text: string }) {
  return (
    <TableRow>
      <TableCell
        className="py-10 text-center text-muted-foreground"
        colSpan={columns}
      >
        {text}
      </TableCell>
    </TableRow>
  );
}

type TableProps = {
  view: NamespaceSecretsView | null;
  loadingText: string;
  disabled: boolean;
  onEdit: (editing: Editing) => void;
  onDelete: (kind: TabValue, name: string) => void;
};

function RegistryTable({
  view,
  loadingText,
  disabled,
  onEdit,
  onDelete,
}: TableProps) {
  const rows = view?.registry ?? [];
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>仓库地址</TableHead>
            <TableHead>用户名</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>正在使用的应用</TableHead>
            <TableHead>最后修改</TableHead>
            <TableHead className="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.host}>
              <TableCell className="font-medium font-mono">
                {row.host}
              </TableCell>
              <TableCell className="font-mono">{row.username || "—"}</TableCell>
              <TableCell>
                <StatusBadge set={row.set} />
              </TableCell>
              <TableCell>
                <UsedBy apps={row.usedBy} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {formatTime(row.updatedAt)}
                {row.updatedBy ? ` · ${row.updatedBy}` : ""}
              </TableCell>
              <TableCell>
                <RowActions
                  disabled={disabled}
                  onDelete={() => onDelete("registry", row.host)}
                  onReset={() =>
                    onEdit({
                      kind: "registry",
                      name: row.host,
                      username: row.username,
                    })
                  }
                />
              </TableCell>
            </TableRow>
          ))}
          {rows.length === 0 && (
            <EmptyRow
              columns={6}
              text={view ? "这个命名空间还没有仓库凭证。" : loadingText}
            />
          )}
        </TableBody>
      </Table>
    </div>
  );
}

function SharedTable({
  view,
  loadingText,
  disabled,
  onEdit,
  onDelete,
}: TableProps) {
  const rows = view?.shared ?? [];
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>名称</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>提到它的应用</TableHead>
            <TableHead>最后修改</TableHead>
            <TableHead>修改人</TableHead>
            <TableHead className="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.name}>
              <TableCell className="font-medium font-mono">
                {row.name}
              </TableCell>
              <TableCell>
                <StatusBadge set={row.set} />
              </TableCell>
              <TableCell>
                <UsedBy apps={row.usedBy} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {formatTime(row.updatedAt)}
              </TableCell>
              <TableCell>{row.updatedBy ?? "—"}</TableCell>
              <TableCell>
                <RowActions
                  disabled={disabled}
                  onDelete={() => onDelete("shared", row.name)}
                  onReset={() =>
                    onEdit({ kind: "shared", name: row.name, username: "" })
                  }
                />
              </TableCell>
            </TableRow>
          ))}
          {rows.length === 0 && (
            <EmptyRow
              columns={6}
              text={view ? "这个命名空间还没有共享 Secret。" : loadingText}
            />
          )}
        </TableBody>
      </Table>
    </div>
  );
}

export function SecretsBoard({
  namespaces,
  initialScope,
  initialTab,
}: SecretsBoardProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [scope, setScope] = useState(initialScope);
  const [tab, setTab] = useState<TabValue>(initialTab);
  const [view, setView] = useState<NamespaceSecretsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);

  const [environmentId = "", namespace = ""] = scope.split("/");
  const clusters = [...new Set(namespaces.map((item) => item.environmentId))];
  const current = namespaces.find(
    (item) => item.environmentId === environmentId && item.name === namespace
  );

  // 切换得快时，先发出的请求可能后回来：只认最后一次请求的结果
  const latest = useRef(0);
  const load = useCallback(() => {
    latest.current += 1;
    const ticket = latest.current;
    setView(null);
    setError(null);
    startTransition(async () => {
      const result = await getNamespaceSecretsAction({
        environmentId,
        namespace,
      });
      if (ticket !== latest.current) {
        return;
      }
      if (result.success) {
        setView(result.data);
      } else {
        setError(result.error.message);
      }
    });
  }, [environmentId, namespace]);

  useEffect(() => {
    load();
  }, [load]);

  // 选的命名空间和标签页记在地址里，刷新和分享链接都回到同一处
  const remember = (nextScope: string, nextTab: TabValue) => {
    const query = new URLSearchParams({ scope: nextScope, tab: nextTab });
    router.replace(`/secrets?${query.toString()}`, { scroll: false });
  };

  const remove = async (kind: TabValue, name: string) => {
    const yes = await confirm({
      title: `删除 ${name}？`,
      description:
        kind === "registry"
          ? "删除后，这个命名空间里的应用再拉这个仓库的 chart 和镜像时不带凭证。正在运行的 Pod 不受影响，之后新建或重启的 Pod 可能拉不到镜像。"
          : "值只保存在集群里，删除后找不回来。还在引用它的应用下次重启时会因为缺少这个值而启动失败。",
      confirmText: "删除",
    });
    if (!yes) {
      return;
    }
    startTransition(async () => {
      const input = { environmentId, namespace };
      const result =
        kind === "registry"
          ? await deleteRegistryCredentialAction({ scope: input, host: name })
          : await deleteSharedSecretAction({ scope: input, name });
      if (result.success) {
        toast.success(`已删除 ${name}`);
        setView(result.data);
      } else {
        toast.error(result.error.message);
      }
    });
  };

  // 以刚读到的为准；还没读到时用页面加载时的状态
  const offline = !(view?.online ?? current?.online ?? true);
  const disabled = pending || offline || !view;
  const loadingText = error ?? "正在读取…";

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-semibold text-xl leading-8">凭证与 Secrets</h1>
          <p className="mt-1 max-w-2xl text-muted-foreground text-sm">
            按命名空间保存，配一次，这个命名空间里的应用都能用。每个集群的每个命名空间各存一份；值只保存在集群里，这里看不到。
          </p>
        </div>
        <Select
          onValueChange={(value) => {
            setScope(value);
            remember(value, tab);
          }}
          value={scope}
        >
          <SelectTrigger aria-label="集群与命名空间" className="min-w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {clusters.map((cluster) => (
              <SelectGroup key={cluster}>
                <SelectLabel className="font-mono">{cluster}</SelectLabel>
                {namespaces
                  .filter((item) => item.environmentId === cluster)
                  .map((item) => (
                    <SelectItem
                      key={`${cluster}/${item.name}`}
                      value={`${cluster}/${item.name}`}
                    >
                      {cluster} / {item.name}（
                      {item.kind === "personal" ? "个人" : "共享"}）
                    </SelectItem>
                  ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>

      {offline && (
        <p className="mt-4 rounded-md border border-destructive/40 px-4 py-3 text-destructive text-sm">
          集群 {environmentId} 的 agent
          不在线，现在只能看登记过的名字，不能修改。
        </p>
      )}
      {view?.publicKeyFingerprint && (
        <p className="mt-4 text-muted-foreground text-xs">
          集群公钥指纹{" "}
          <span className="font-mono">{view.publicKeyFingerprint}</span>
        </p>
      )}

      <Tabs
        className="mt-4"
        onValueChange={(value) => {
          const next = value === "shared" ? "shared" : "registry";
          setTab(next);
          remember(scope, next);
        }}
        value={tab}
      >
        <TabsList>
          <TabsTrigger value="registry">仓库凭证</TabsTrigger>
          <TabsTrigger value="shared">共享 Secrets</TabsTrigger>
        </TabsList>

        <TabsContent className="mt-4" value="registry">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-3xl text-muted-foreground text-sm">
              拉
              chart、读版本列表和拉镜像时用，按仓库地址自动匹配，公开仓库不用加。拉镜像是通过这个命名空间的
              default 服务账号生效的，只对之后新建的 Pod 起作用；chart
              用了自己的服务账号时，要在 Helm values 里把拉取凭证指向 Secret{" "}
              <span className="font-mono">{REGISTRY_SECRET_NAME}</span>
              。注意：加了某个仓库的凭证后，这个命名空间里来自该仓库的镜像都改用它拉，所以它要能拉到这里用到的全部镜像。
            </p>
            <Button
              disabled={disabled}
              onClick={() =>
                setEditing({ kind: "registry", name: "", username: "" })
              }
              size="sm"
            >
              添加仓库凭证
            </Button>
          </div>
          <RegistryTable
            disabled={disabled}
            loadingText={loadingText}
            onDelete={remove}
            onEdit={setEditing}
            view={view}
          />
        </TabsContent>

        <TabsContent className="mt-4" value="shared">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-3xl text-muted-foreground text-sm">
              这个命名空间里多个应用共用的 Secrets，全部存进 Secret{" "}
              <span className="font-mono">{SHARED_SECRET_NAME}</span>
              ，应用在 Helm values
              里按这个名字引用。只给一个应用用的，在那个应用的「配置」里加。
            </p>
            <Button
              disabled={disabled}
              onClick={() =>
                setEditing({ kind: "shared", name: "", username: "" })
              }
              size="sm"
            >
              添加 Secret
            </Button>
          </div>
          <SharedTable
            disabled={disabled}
            loadingText={loadingText}
            onDelete={remove}
            onEdit={setEditing}
            view={view}
          />
          <p className="mt-3 text-muted-foreground text-sm">
            改动后，引用它的应用要重启才会用上新的值。「提到它的应用」是按应用的
            Helm values 里有没有出现这个名字判断的，只作参考。
          </p>
        </TabsContent>
      </Tabs>

      <EditDialog
        editing={editing}
        onClose={() => setEditing(null)}
        onSaved={setView}
        view={view}
      />
    </>
  );
}
