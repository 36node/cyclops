"use client";

import {
  REGISTRY_SECRET_NAME,
  SHARED_SECRET_NAME,
} from "@repo/agent-protocol/namespace";
import type {
  NamespaceSecretsView,
  UsableNamespace,
} from "@repo/services/deploy";
import {
  Button,
  cn,
  confirm,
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
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  PAGE_TITLE,
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_LAST,
  TABLE_ROW,
  TABS_LIST,
  TABS_TRIGGER,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { formatTime } from "@/features/apps";
import { ScopePicker } from "@/features/common/scope-picker";
import {
  deleteRegistryCredentialAction,
  deleteSharedSecretAction,
  getNamespaceSecretsAction,
} from "@/features/secrets/action";
import { RegistryCredentialDialog } from "@/features/secrets/registry-credential-dialog";
import { SharedSecretDialog } from "@/features/secrets/shared-secret-dialog";

type TabValue = "registry" | "shared";

type SecretsBoardProps = {
  namespaces: UsableNamespace[];
  initialScope: string;
  initialTab: TabValue;
};

/** 正在录入的东西。name 为空表示新增；重新设置时名字不能改 */
type Editing = { kind: TabValue; name: string; username: string };

/** 设计稿里的小按钮：30px 高、13px 字、8px 圆角 */
const SMALL_BUTTON = "h-[30px] rounded-lg px-2.5 text-[13px]";
const CELL = cn(TD, "text-[13px]");
const NAME_CELL = cn(CELL, TABLE_FIRST, "font-mono font-semibold");
const INTRO = "max-w-[640px] text-[13px] text-muted-foreground";

function StatusTag({ set }: { set: boolean | null }) {
  if (set === null) {
    return <Tag tone="warn">未知</Tag>;
  }
  return set ? <Tag tone="ok">已设置</Tag> : <Tag tone="bad">集群里没有</Tag>;
}

function UsedBy({ apps }: { apps: { id: string; name: string }[] }) {
  if (apps.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span className="whitespace-normal">
      {apps.map((app, index) => (
        <Fragment key={app.id}>
          {index > 0 && "、"}
          <Link className="hover:underline" href={`/apps/${app.id}`}>
            {app.name}
          </Link>
        </Fragment>
      ))}
    </span>
  );
}

type RowActionsProps = {
  disabled: boolean;
  onReset: () => void;
  onDelete: () => void;
};

function RowActions({ disabled, onReset, onDelete }: RowActionsProps) {
  return (
    <span className="flex justify-end">
      <Button
        className={SMALL_BUTTON}
        disabled={disabled}
        onClick={onReset}
        size="sm"
        variant="ghost"
      >
        重新设置
      </Button>
      <Button
        className={cn(SMALL_BUTTON, "text-destructive hover:text-destructive")}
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
        className="py-10 text-center text-[13px] text-muted-foreground"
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
    <div className={cn(TABLE_FRAME, "overflow-x-auto")}>
      <Table className="min-w-[760px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(TH, TABLE_FIRST)}>仓库地址</TableHead>
            <TableHead className={TH}>用户名</TableHead>
            <TableHead className={TH}>状态</TableHead>
            <TableHead className={TH}>正在使用的应用</TableHead>
            <TableHead className={cn(TH, "w-[150px]")}>最后修改</TableHead>
            <TableHead className={cn(TH, TABLE_LAST, "w-[140px]")}>
              操作
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow className={TABLE_ROW} key={row.host}>
              <TableCell className={NAME_CELL}>{row.host}</TableCell>
              <TableCell className={cn(CELL, "font-mono")}>
                {row.username || "—"}
              </TableCell>
              <TableCell className={CELL}>
                <StatusTag set={row.set} />
              </TableCell>
              <TableCell className={CELL}>
                <UsedBy apps={row.usedBy} />
              </TableCell>
              <TableCell className={cn(CELL, "text-muted-foreground")}>
                {formatTime(row.updatedAt)}
              </TableCell>
              <TableCell className={cn(TD, TABLE_LAST, "py-0")}>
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
              text={
                view ? `这个${ownerLabel(view)}还没有仓库凭证。` : loadingText
              }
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
    <div className={cn(TABLE_FRAME, "overflow-x-auto")}>
      <Table className="min-w-[760px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(TH, TABLE_FIRST)}>名称</TableHead>
            <TableHead className={TH}>状态</TableHead>
            <TableHead className={TH}>引用它的应用</TableHead>
            <TableHead className={cn(TH, "w-[150px]")}>最后修改</TableHead>
            <TableHead className={cn(TH, "w-[120px]")}>修改人</TableHead>
            <TableHead className={cn(TH, TABLE_LAST, "w-[140px]")}>
              操作
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow className={TABLE_ROW} key={row.name}>
              <TableCell className={NAME_CELL}>{row.name}</TableCell>
              <TableCell className={CELL}>
                <StatusTag set={row.set} />
              </TableCell>
              <TableCell className={CELL}>
                <UsedBy apps={row.usedBy} />
              </TableCell>
              <TableCell className={cn(CELL, "text-muted-foreground")}>
                {formatTime(row.updatedAt)}
              </TableCell>
              <TableCell className={CELL}>{row.updatedBy ?? "—"}</TableCell>
              <TableCell className={cn(TD, TABLE_LAST, "py-0")}>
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
              text={
                view
                  ? `这个${ownerLabel(view)}还没有共享 Secret。`
                  : loadingText
              }
            />
          )}
        </TableBody>
      </Table>
    </div>
  );
}

type EditDialogProps = {
  editing: Editing | null;
  view: NamespaceSecretsView | null;
  onClose: () => void;
  onSaved: (view: NamespaceSecretsView) => void;
};

function EditDialog({ editing, view, onClose, onSaved }: EditDialogProps) {
  if (!(editing && view)) {
    return null;
  }
  const scope = {
    environmentId: view.environmentId,
    namespace: view.namespace,
  };
  if (editing.kind === "shared") {
    return (
      <SharedSecretDialog
        name={editing.name}
        onClose={onClose}
        onSaved={onSaved}
        publicKey={view.publicKey}
        scope={scope}
      />
    );
  }
  return (
    <RegistryCredentialDialog
      host={editing.name}
      mode={editing.name === "" ? "new" : "reset"}
      onClose={onClose}
      onSaved={onSaved}
      publicKey={view.publicKey}
      scope={scope}
      username={editing.username}
    />
  );
}

/** 表格空状态里怎么称呼当前范围：模式的模板（「前缀*」）或命名空间 */
const ownerLabel = (view: NamespaceSecretsView) =>
  view.namespace.endsWith("*") ? "模板" : "命名空间";

/** 模式的模板、派生的命名空间：说清楚部署前怎么套模板（ADR-0011） */
function TemplateNotice({ current }: { current: UsableNamespace | undefined }) {
  if (!current) {
    return null;
  }
  const rule =
    "仓库凭证按模板覆盖同一个仓库地址，共享 Secrets 只补那边还没有的变量，已有的不改；模板里删掉的不会从命名空间里删。";
  if (current.name.endsWith("*")) {
    return (
      <p className="mt-4 rounded-lg border px-4 py-3 text-muted-foreground text-sm">
        这是模式 <span className="font-mono">{current.name}</span>{" "}
        的模板。每次部署到匹配的命名空间前，agent 把这里的值写进那个命名空间：
        {rule}
      </p>
    );
  }
  if (current.pattern) {
    return (
      <p className="mt-4 rounded-lg border px-4 py-3 text-muted-foreground text-sm">
        这个命名空间来自模式{" "}
        <span className="font-mono">{current.pattern}</span>
        ，每次部署前按模板补齐：{rule}
      </p>
    );
  }
  return null;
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
  const current = namespaces.find(
    (item) => item.environmentId === environmentId && item.name === namespace
  );
  const isTemplate = namespace.endsWith("*");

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
    let description =
      kind === "registry"
        ? "删除后，这个命名空间里的应用再拉这个仓库的 chart 和镜像时不带凭证。正在运行的 Pod 不受影响，之后新建或重启的 Pod 可能拉不到镜像。"
        : "值只保存在集群里，删除后找不回来。还在引用它的应用下次重启时会因为缺少这个值而启动失败。";
    if (isTemplate) {
      description =
        "只从模板里删掉：之后新建的命名空间不再带它，已经写进各命名空间的不受影响。";
    }
    const yes = await confirm({
      title: `删除 ${name}？`,
      description,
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
          <h1 className={PAGE_TITLE}>凭证与 Secrets</h1>
          <p className="mt-1 max-w-[620px] text-muted-foreground text-sm">
            按命名空间保存，配一次，这个命名空间里的应用都能用。每个集群的每个命名空间各存一份；值只保存在集群里，这里看不到。
          </p>
        </div>
        <ScopePicker
          namespaces={namespaces}
          onChange={(value) => {
            setScope(value);
            remember(value, tab);
          }}
          size="page"
          value={scope}
        />
      </div>

      <TemplateNotice current={current} />

      {offline && (
        <p className="mt-4 rounded-lg border border-destructive/40 px-4 py-3 text-destructive text-sm">
          集群 {environmentId} 的 agent
          不在线，现在只能看登记过的名字，不能修改。
        </p>
      )}

      <Tabs
        className="mt-6 gap-0"
        onValueChange={(value) => {
          const next = value === "shared" ? "shared" : "registry";
          setTab(next);
          remember(scope, next);
        }}
        value={tab}
      >
        <TabsList className={TABS_LIST}>
          <TabsTrigger className={TABS_TRIGGER} value="registry">
            仓库凭证
          </TabsTrigger>
          <TabsTrigger className={TABS_TRIGGER} value="shared">
            共享 Secrets
          </TabsTrigger>
        </TabsList>

        <TabsContent className="mt-4" value="registry">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <p className={INTRO}>
              拉
              chart、读版本列表和拉镜像时用，按仓库地址自动匹配，公开仓库不用加。拉镜像是通过这个命名空间的
              default 服务账号生效的，只对之后新建的 Pod 起作用；chart
              用了自己的服务账号时，要在 Helm values 里把拉取凭证指向 Secret{" "}
              <span className="font-mono">{REGISTRY_SECRET_NAME}</span>
              。注意：加了某个仓库的凭证后，这个命名空间里来自该仓库的镜像都改用它拉，所以它要能拉到这里用到的全部镜像。
            </p>
            <Button
              className={SMALL_BUTTON}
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
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <p className={INTRO}>
              这个命名空间里多个应用共用的 Secrets，全部存进 Secret{" "}
              <span className="font-mono">{SHARED_SECRET_NAME}</span>
              ，应用在 Helm values
              里按这个名字引用。只给一个应用用的，在那个应用的「配置」里加。
            </p>
            <Button
              className={SMALL_BUTTON}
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
          <p className="mt-2.5 text-muted-foreground text-xs">
            {isTemplate
              ? "改动只在之后部署到匹配的命名空间时生效；命名空间里已有的变量不会被改。"
              : "改动后，引用它的应用要重启才会用上新的值。"}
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
