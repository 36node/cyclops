"use client";

import { chooseChartVersion } from "@repo/agent-protocol/namespace";
import { sealSecret } from "@repo/agent-protocol/secret";
import type {
  NamespaceSecretsView,
  UsableNamespace,
} from "@repo/services/deploy";
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@repo/ui";
import { Maximize2Icon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  FIELD,
  HINT,
  TABS_LIST,
  TABS_TRIGGER,
} from "@/components/design/styles";
import {
  type ChartDefaults,
  checkValuesYaml,
  ValuesEditor,
} from "@/features/apps";
import {
  chartDefaultsAction,
  chartVersionsAction,
  createAppAction,
  deployAppAction,
} from "@/features/apps/action";
import { ScopePicker, scopeValue } from "@/features/common/scope-picker";
import {
  listSecretClustersAction,
  setTargetSecretsAction,
} from "@/features/deploy/action";
import { getNamespaceSecretsAction } from "@/features/secrets/action";
import {
  chartRegistryHost,
  RegistryCredentialDialog,
} from "@/features/secrets/registry-credential-dialog";

type NewAppFormProps = { id: string; namespaces: UsableNamespace[] };

type SecretRow = { key: number; name: string; value: string };

const NAME_PATTERN = /^[a-z0-9]([-a-z0-9]{0,38}[a-z0-9])?$/;
const CHART_PATTERN = /^oci:\/\/[\w.\-:/]+$/;
const SECRET_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const NO_DEPLOY = "__none__";
const APP_PROFILE = "default";

const MONO_INPUT = `${FIELD} px-2.5 font-mono text-[13px] md:text-[13px]`;
const TEXT_INPUT = `${FIELD} px-2.5`;
/** 设计稿里的小按钮：30px 高、13px 字、8px 圆角 */
const SMALL_BUTTON = "h-[30px] rounded-lg px-2.5 text-[13px]";
const BUTTON = "rounded-lg shadow-none";

const deployable = (version: string) => version !== "" && version !== NO_DEPLOY;

function Hint({ children }: { children: ReactNode }) {
  return <span className={HINT}>{children}</span>;
}

function Field({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-1.5">{children}</div>;
}

function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono">{children}</span>;
}

type SecretsFieldsProps = {
  rows: SecretRow[];
  secretName: string;
  suffix: string;
  onChange: (rows: SecretRow[]) => void;
};

function SecretsFields({
  rows,
  secretName,
  suffix,
  onChange,
}: SecretsFieldsProps) {
  const update = (key: number, patch: Partial<SecretRow>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  return (
    <Field>
      <Hint>
        可以不填。值在创建时用集群公钥加密后直接写进集群，这里不保存，之后也看不到。
      </Hint>
      <div className="flex flex-col gap-2">
        {rows.map((row) => (
          <div className="flex items-center gap-2" key={row.key}>
            <div className="min-w-0 flex-1">
              <Input
                aria-label="Secrets 名称"
                className={MONO_INPUT}
                onChange={(event) =>
                  update(row.key, { name: event.target.value })
                }
                placeholder="名称，如 DATABASE_URL"
                value={row.name}
              />
            </div>
            <div className="min-w-0 flex-[1.4]">
              <Input
                aria-label="Secret 的值"
                autoComplete="new-password"
                className={TEXT_INPUT}
                onChange={(event) =>
                  update(row.key, { value: event.target.value })
                }
                placeholder="值"
                type="password"
                value={row.value}
              />
            </div>
            <Button
              aria-label="删除这一行"
              className="size-[30px] rounded-lg text-muted-foreground"
              onClick={() =>
                onChange(rows.filter((item) => item.key !== row.key))
              }
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <XIcon className="size-3.5" />
            </Button>
          </div>
        ))}
        <div>
          <Button
            className={`${SMALL_BUTTON} shadow-none`}
            onClick={() =>
              onChange([...rows, { key: Date.now(), name: "", value: "" }])
            }
            size="sm"
            type="button"
            variant="outline"
          >
            添加一行
          </Button>
        </div>
      </div>
      <Hint>
        只给这个应用用，全部存进 Secret <Mono>{secretName}</Mono>，在 Helm
        values 里按这个名字引用。名字里的 <Mono>{suffix}</Mono>{" "}
        是已经为这个应用生成的 id，用来和重名的应用区分。多个应用共用的放到
        <Link
          className="text-foreground hover:underline"
          href="/secrets?tab=shared"
        >
          「凭证与 Secrets」
        </Link>
        里的共享 Secrets。
      </Hint>
    </Field>
  );
}

/** 把填的 Secret 逐个用集群公钥加密后提交；返回失败原因，成功返回 null */
async function saveSecrets(
  appKey: string,
  environmentId: string,
  rows: SecretRow[]
): Promise<string | null> {
  if (rows.length === 0) {
    return null;
  }
  const clusters = await listSecretClustersAction({
    appId: appKey,
    profile: APP_PROFILE,
  });
  const cluster = clusters.success
    ? clusters.data.find((item) => item.environmentId === environmentId)
    : undefined;
  if (!cluster?.publicKey) {
    return "集群的 agent 还没有上报公钥，Secret 没有保存";
  }
  const items = await Promise.all(
    rows.map(async (row) => ({
      name: row.name,
      sealed: await sealSecret(
        cluster.publicKey as string,
        {
          envId: environmentId,
          appId: appKey,
          namespace: cluster.target.namespace,
          release: cluster.target.release,
          name: row.name,
        },
        row.value
      ),
    }))
  );
  const result = await setTargetSecretsAction({
    appId: appKey,
    environmentId,
    profile: APP_PROFILE,
    items,
  });
  return result.success ? null : result.error.message;
}

function validate(input: {
  name: string;
  chartRef: string;
  environmentId: string;
  values: string;
  secrets: SecretRow[];
}): string | null {
  if (!NAME_PATTERN.test(input.name)) {
    return "应用名称只能用小写字母、数字和连字符，最多 40 个字符";
  }
  if (!CHART_PATTERN.test(input.chartRef)) {
    return "Chart 地址要以 oci:// 开头";
  }
  if (!input.environmentId) {
    return "请选择集群与命名空间";
  }
  const yamlProblem = checkValuesYaml(input.values);
  if (yamlProblem) {
    return `Helm values 有问题：${yamlProblem}`;
  }
  const filled = input.secrets.filter((row) => row.name || row.value);
  const broken = filled.some(
    (row) => !(SECRET_NAME_PATTERN.test(row.name) && row.value)
  );
  return broken ? "Secret 的名称要是字母、数字、下划线，并且值不能为空" : null;
}

type VersionFieldProps = {
  versions: string[] | null;
  version: string;
  loading: boolean;
  onChange: (value: string) => void;
};

function versionHint(listed: boolean, loading: boolean): string {
  if (listed) {
    return "版本列表从上面的 chart 地址读取。";
  }
  if (loading) {
    return "正在经集群读取这个 chart 的版本列表…";
  }
  return "没有读到版本列表时直接填版本号。私有仓库要先给这个命名空间添加仓库凭证。";
}

function VersionField({
  versions,
  version,
  loading,
  onChange,
}: VersionFieldProps) {
  const listed = versions !== null && versions.length > 0;
  return (
    <Field>
      <Label htmlFor="app-version">首次部署的版本</Label>
      {listed ? (
        <Select onValueChange={onChange} value={version}>
          <SelectTrigger className={`${FIELD} w-full`} id="app-version">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {versions.map((item, index) => (
              <SelectItem key={item} value={item}>
                {item}
                {index === 0 ? "（最新）" : ""}
              </SelectItem>
            ))}
            <SelectItem value={NO_DEPLOY}>先不部署，只创建</SelectItem>
          </SelectContent>
        </Select>
      ) : (
        <Input
          className={MONO_INPUT}
          id="app-version"
          onChange={(event) => onChange(event.target.value.trim())}
          placeholder="chart 版本号，如 1.4.2；留空就先不部署"
          value={version === NO_DEPLOY ? "" : version}
        />
      )}
      <Hint>{versionHint(listed, loading)}</Hint>
    </Field>
  );
}

/** chart 地址和命名空间定下来后，经那个集群的 agent 读版本；读不到就手填 */
function useChartVersions(
  chartRef: string,
  environmentId: string,
  namespace: string,
  /** 变了就重读一次：刚加了仓库凭证之后 */
  reload: number
) {
  const [versions, setVersions] = useState<string[] | null>(null);
  const [version, setVersion] = useState("");
  const [loading, setLoading] = useState(false);
  const listed = useRef(false);
  const loadedChart = useRef("");

  // biome-ignore lint/correctness/useExhaustiveDependencies: reload 只用来触发重读
  useEffect(() => {
    if (!(CHART_PATTERN.test(chartRef) && environmentId && namespace)) {
      setVersions(null);
      setLoading(false);
      return;
    }
    let stale = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const list = await chartVersionsAction({
        environmentId,
        namespace,
        chartRef,
      })
        .then((result) => (result.success ? result.data : []))
        .catch(() => []);
      if (stale) {
        return;
      }
      setVersions(list);
      setLoading(false);
      const chartChanged = loadedChart.current !== chartRef;
      const pickedFromList = listed.current;
      loadedChart.current = chartRef;
      listed.current = list.length > 0;
      setVersion((current) =>
        chooseChartVersion({
          current,
          versions: list,
          chartChanged,
          pickedFromList,
          keep: [NO_DEPLOY],
        })
      );
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [chartRef, environmentId, namespace, reload]);

  return { versions, version, setVersion, loading };
}

/** 选中的命名空间里已有的仓库凭证和集群公钥；读不到就当没有 */
function useNamespaceView(environmentId: string, namespace: string) {
  const [view, setView] = useState<NamespaceSecretsView | null>(null);

  useEffect(() => {
    setView(null);
    if (!(environmentId && namespace)) {
      return;
    }
    let stale = false;
    getNamespaceSecretsAction({ environmentId, namespace })
      .then((result) => {
        if (!stale && result.success) {
          setView(result.data);
        }
      })
      .catch(() => {
        // 读不到只是不提示「已添加凭证」，不影响创建
      });
    return () => {
      stale = true;
    };
  }, [environmentId, namespace]);

  return [view, setView] as const;
}

type ChartFieldProps = {
  chartRef: string;
  onChange: (value: string) => void;
  environmentId: string;
  namespace: string;
  view: NamespaceSecretsView | null;
  onViewChange: (view: NamespaceSecretsView) => void;
};

function ChartField({
  chartRef,
  onChange,
  environmentId,
  namespace,
  view,
  onViewChange,
}: ChartFieldProps) {
  const [adding, setAdding] = useState(false);
  // 刚在这里保存过的那一条：集群还没回报之前也算已添加
  const [savedKey, setSavedKey] = useState("");
  const host = chartRegistryHost(chartRef);
  const key = `${environmentId}/${namespace}/${host}`;
  const saved =
    savedKey === key ||
    (view?.registry.some((item) => item.host === host && item.set !== false) ??
      false);

  const openDialog = () => {
    if (!CHART_PATTERN.test(chartRef)) {
      toast.error("先填好 Chart 地址，凭证是给地址里的仓库加的");
      return;
    }
    if (!environmentId) {
      toast.error("请选择集群与命名空间");
      return;
    }
    setAdding(true);
  };

  return (
    <Field>
      <Label htmlFor="chart-ref">Chart 地址</Label>
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <Input
            className={MONO_INPUT}
            id="chart-ref"
            onChange={(event) => onChange(event.target.value.trim())}
            placeholder="oci://仓库地址/路径/chart 名"
            value={chartRef}
          />
        </div>
        <Button
          className={BUTTON}
          onClick={openDialog}
          type="button"
          variant="outline"
        >
          添加凭证
        </Button>
      </div>
      <Hint>
        helm chart 在 OCI 仓库里的地址，以 oci://
        开头。哪家的仓库都可以，只要目标集群能访问到。私有仓库要先添加凭证，公开仓库不用。
      </Hint>
      {saved && (
        <span className="text-green-800 text-xs dark:text-green-400">
          已为 <Mono>{host}</Mono> 添加凭证，拉取这个 chart 时会用上。
        </span>
      )}
      {adding && (
        <RegistryCredentialDialog
          host={host}
          mode="chart"
          onClose={() => setAdding(false)}
          onSaved={(next) => {
            setSavedKey(key);
            onViewChange(next);
          }}
          publicKey={view?.publicKey ?? null}
          scope={{ environmentId, namespace }}
        />
      )}
    </Field>
  );
}

function ValuesSummary({
  values,
  lines,
  onOpen,
}: {
  values: string;
  lines: number;
  onOpen: () => void;
}) {
  return (
    <Field>
      <Hint>
        覆盖 chart 默认值的 YAML，可以留空，留空就全部用 chart
        的默认值。创建后在「配置」里还能改。
      </Hint>
      <div className="overflow-hidden rounded-lg border">
        <div className="flex items-center justify-between gap-2 border-b bg-neutral-50 py-2 pr-2 pl-3 dark:bg-neutral-900">
          <Hint>{lines === 0 ? "还没有填" : `已填 ${lines} 行`}</Hint>
          <Button
            className={`${SMALL_BUTTON} shadow-none`}
            onClick={onOpen}
            size="sm"
            type="button"
            variant="outline"
          >
            <Maximize2Icon className="size-3.5" />
            打开编辑器
          </Button>
        </div>
        <pre className="m-0 max-h-[264px] overflow-hidden whitespace-pre-wrap px-3 py-2.5 font-mono text-[13px] text-neutral-700 leading-5 dark:text-neutral-300">
          {lines === 0 ? "（空，全部使用 chart 默认值）" : values.trim()}
        </pre>
      </div>
    </Field>
  );
}

type CreateInput = {
  id: string;
  name: string;
  chartRef: string;
  environmentId: string;
  namespace: string;
  values: string;
  secrets: SecretRow[];
  deployVersion: string | undefined;
};

type CreateOutcome = { ok: boolean; message: string; href: string | null };

/** 创建应用、保存 Secret、下发部署；返回要提示的话和要去的页面 */
async function createApp(input: CreateInput): Promise<CreateOutcome> {
  const { id, secrets, deployVersion, ...app } = input;
  const created = await createAppAction({ id, ...app });
  if (!created.success) {
    return { ok: false, message: created.error.message, href: null };
  }
  const secretProblem = await saveSecrets(
    created.data.key,
    app.environmentId,
    secrets.filter((row) => row.name)
  );
  if (secretProblem) {
    return {
      ok: false,
      message: `应用已创建，但 Secret 没有保存：${secretProblem}`,
      href: `/apps/${id}?tab=config`,
    };
  }
  const href = `/apps/${id}`;
  if (!deployVersion) {
    return { ok: true, message: "应用已创建", href };
  }
  const deployed = await deployAppAction({ id, chartVersion: deployVersion });
  return deployed.success
    ? { ok: true, message: "应用已创建，已下发部署", href }
    : {
        ok: false,
        message: `应用已创建，但部署没有下发：${deployed.error.message}`,
        href,
      };
}

function submitLabel(waiting: boolean, version: string): string {
  if (waiting) {
    return "正在读取版本…";
  }
  return deployable(version) ? "创建并部署" : "创建";
}

function TabNote({ children }: { children: ReactNode }) {
  return (
    <span className="font-normal text-muted-foreground text-xs">
      {children}
    </span>
  );
}

export function NewAppForm({ id: initialId, namespaces }: NewAppFormProps) {
  // 页面重新渲染时服务端会再生成一个 id，这里只认第一次拿到的
  const [id] = useState(initialId);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState("basic");
  const [name, setName] = useState("");
  const [chartRef, setChartRef] = useState("");
  const firstOnline = namespaces.find((item) => item.online) ?? namespaces[0];
  const [scope, setScope] = useState(
    firstOnline ? scopeValue(firstOnline) : ""
  );
  const [values, setValues] = useState("");
  const [secrets, setSecrets] = useState<SecretRow[]>([
    { key: 0, name: "", value: "" },
  ]);
  const [editing, setEditing] = useState(false);
  const [defaults, setDefaults] = useState<ChartDefaults>({ state: "loading" });

  const suffix = id.slice("app_".length);
  const release = `${name || "<名称>"}-${suffix}`;
  const [environmentId = "", namespace = ""] = scope.split("/");
  const [reload, setReload] = useState(0);
  const { versions, version, setVersion, loading } = useChartVersions(
    chartRef,
    environmentId,
    namespace,
    reload
  );
  const [view, setView] = useNamespaceView(environmentId, namespace);
  const online =
    namespaces.find((item) => scopeValue(item) === scope)?.online ?? false;
  // 版本还没读回来、也没手填时，按钮不能悄悄变成只创建不部署；集群离线时读不到，不拦
  const waiting = loading && version === "" && online;

  const openEditor = () => {
    setEditing(true);
    if (!(CHART_PATTERN.test(chartRef) && environmentId)) {
      setDefaults({
        state: "error",
        message: "先在「基本信息」里填好 chart 地址和集群",
      });
      return;
    }
    setDefaults({ state: "loading" });
    startTransition(async () => {
      const result = await chartDefaultsAction({
        environmentId,
        namespace,
        chartRef,
        ...(deployable(version) && { chartVersion: version }),
      });
      setDefaults(
        result.success
          ? { state: "ready", text: result.data }
          : { state: "error", message: result.error.message }
      );
    });
  };

  const submit = () => {
    const problem = validate({
      name,
      chartRef,
      environmentId,
      values,
      secrets,
    });
    if (problem) {
      toast.error(problem);
      return;
    }
    startTransition(async () => {
      const outcome = await createApp({
        id,
        name,
        chartRef,
        environmentId,
        namespace,
        values,
        secrets,
        deployVersion: deployable(version) ? version : undefined,
      });
      if (outcome.ok) {
        toast.success(outcome.message);
      } else {
        toast.error(outcome.message);
      }
      if (outcome.href) {
        router.push(outcome.href);
      }
    });
  };

  const valueLines =
    values.trim() === "" ? 0 : values.trim().split("\n").length;
  const namedSecrets = secrets.filter((row) => row.name.trim() !== "").length;

  return (
    <div className="mt-5 flex flex-col gap-[18px]">
      <Tabs className="gap-[18px]" onValueChange={setTab} value={tab}>
        <TabsList className={`${TABS_LIST} flex-wrap`}>
          <TabsTrigger className={TABS_TRIGGER} value="basic">
            基本信息
          </TabsTrigger>
          <TabsTrigger className={`${TABS_TRIGGER} gap-2`} value="values">
            Helm values
            <TabNote>{valueLines === 0 ? "未填" : `${valueLines} 行`}</TabNote>
          </TabsTrigger>
          <TabsTrigger className={`${TABS_TRIGGER} gap-2`} value="secrets">
            Secrets
            <TabNote>
              {namedSecrets === 0 ? "未填" : `${namedSecrets} 项`}
            </TabNote>
          </TabsTrigger>
        </TabsList>

        <TabsContent className="flex flex-col gap-[18px]" value="basic">
          <Field>
            <Label htmlFor="app-name">应用名称</Label>
            <Input
              className={TEXT_INPUT}
              id="app-name"
              onChange={(event) => setName(event.target.value)}
              value={name}
            />
            <Hint>
              小写字母、数字和连字符。可以和已有应用重名，系统用自动生成的 id
              区分。
            </Hint>
          </Field>
          <ChartField
            chartRef={chartRef}
            environmentId={environmentId}
            namespace={namespace}
            onChange={setChartRef}
            onViewChange={(next) => {
              setView(next);
              setReload((count) => count + 1);
            }}
            view={view}
          />
          <Field>
            <Label htmlFor="app-scope">集群与命名空间</Label>
            <ScopePicker
              id="app-scope"
              namespaces={namespaces}
              onChange={setScope}
              value={scope}
            />
            <Hint>
              应用装到哪个集群的哪个命名空间。默认是你的个人命名空间。创建后不能更换，要换就新建另一个应用。
            </Hint>
          </Field>
          <VersionField
            loading={loading}
            onChange={setVersion}
            version={version}
            versions={versions}
          />
        </TabsContent>

        <TabsContent value="values">
          <ValuesSummary
            lines={valueLines}
            onOpen={openEditor}
            values={values}
          />
        </TabsContent>

        <TabsContent value="secrets">
          <SecretsFields
            onChange={setSecrets}
            rows={secrets}
            secretName={`${release}-cyclops-secrets`}
            suffix={suffix}
          />
        </TabsContent>
      </Tabs>

      <div className="flex justify-end gap-2">
        <Button asChild className={BUTTON} variant="outline">
          <Link href="/apps">取消</Link>
        </Button>
        <Button
          className={BUTTON}
          disabled={pending || waiting}
          onClick={submit}
        >
          {submitLabel(waiting, version)}
        </Button>
      </div>

      <ValuesEditor
        actions={(text, valid) => (
          <Button
            disabled={!valid}
            onClick={() => {
              setValues(text);
              setEditing(false);
            }}
          >
            完成
          </Button>
        )}
        defaults={defaults}
        initial={values}
        onCancel={() => setEditing(false)}
        open={editing}
        subtitle={
          <>
            {name || "新应用"} ·{" "}
            <Mono>{chartRef.split("/").pop() || "还没填 chart"}</Mono>
            {deployable(version) ? ` ${version}` : ""}
          </>
        }
      />
    </div>
  );
}
