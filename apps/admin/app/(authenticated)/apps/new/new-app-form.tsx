"use client";

import { chooseChartVersion } from "@repo/agent-protocol/namespace";
import { sealSecret } from "@repo/agent-protocol/secret";
import type { UsableNamespace } from "@repo/services/deploy";
import {
  Button,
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
import { Maximize2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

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
import {
  listSecretClustersAction,
  setTargetSecretsAction,
} from "@/features/deploy/action";

type NewAppFormProps = { id: string; namespaces: UsableNamespace[] };

type SecretRow = { key: number; name: string; value: string };

const NAME_PATTERN = /^[a-z0-9]([-a-z0-9]{0,38}[a-z0-9])?$/;
const CHART_PATTERN = /^oci:\/\/[\w.\-:/]+$/;
const SECRET_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const NO_DEPLOY = "__none__";
const APP_PROFILE = "default";
const PREVIEW_LINES = 8;

const scopeValue = (item: UsableNamespace) =>
  `${item.environmentId}/${item.name}`;

function groupByCluster(namespaces: UsableNamespace[]) {
  const groups = new Map<string, UsableNamespace[]>();
  for (const item of namespaces) {
    groups.set(item.environmentId, [
      ...(groups.get(item.environmentId) ?? []),
      item,
    ]);
  }
  return [...groups.entries()];
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}

function SecretsFields({
  rows,
  secretName,
  onChange,
}: {
  rows: SecretRow[];
  secretName: string;
  onChange: (rows: SecretRow[]) => void;
}) {
  const update = (key: number, patch: Partial<SecretRow>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  return (
    <div className="space-y-3">
      <Hint>
        可以不填。值在创建时用集群公钥加密后直接写进集群，这里不保存，之后也看不到。
      </Hint>
      {rows.map((row) => (
        <div className="flex gap-2" key={row.key}>
          <Input
            aria-label="Secret 名称"
            className="font-mono"
            onChange={(event) => update(row.key, { name: event.target.value })}
            placeholder="名称，如 DATABASE_URL"
            value={row.name}
          />
          <Input
            aria-label="Secret 值"
            autoComplete="new-password"
            onChange={(event) => update(row.key, { value: event.target.value })}
            placeholder="值"
            type="password"
            value={row.value}
          />
          <Button
            aria-label="删除这一行"
            onClick={() =>
              onChange(rows.filter((item) => item.key !== row.key))
            }
            size="icon"
            type="button"
            variant="ghost"
          >
            <Trash2Icon />
          </Button>
        </div>
      ))}
      <Button
        onClick={() =>
          onChange([...rows, { key: Date.now(), name: "", value: "" }])
        }
        size="sm"
        type="button"
        variant="outline"
      >
        <PlusIcon />
        添加一行
      </Button>
      <Hint>
        只给这个应用用，全部存进 Secret{" "}
        <span className="font-mono text-foreground">{secretName}</span>
        ，在 Helm values 里按这个名字引用（chart 支持时由 cyclops 自动填进{" "}
        <span className="font-mono">cyclops.secretName</span>
        ）。
      </Hint>
    </div>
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

function VersionField({
  versions,
  version,
  onChange,
}: {
  versions: string[] | null;
  version: string;
  onChange: (value: string) => void;
}) {
  const listed = versions !== null && versions.length > 0;
  return (
    <div className="space-y-2">
      <Label htmlFor="app-version">首次部署的版本</Label>
      {listed ? (
        <Select onValueChange={onChange} value={version}>
          <SelectTrigger className="w-full" id="app-version">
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
          className="font-mono"
          id="app-version"
          onChange={(event) => onChange(event.target.value.trim())}
          placeholder="chart 版本号，如 1.4.2；留空就先不部署"
          value={version === NO_DEPLOY ? "" : version}
        />
      )}
      <Hint>
        {listed
          ? "版本列表从上面的 chart 地址读取。"
          : "没有读到版本列表时直接填版本号。私有仓库要先在「凭证与 Secrets」里给这个命名空间加仓库凭证。"}
      </Hint>
    </div>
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
  const [versions, setVersions] = useState<string[] | null>(null);
  const [version, setVersion] = useState("");
  const listed = useRef(false);
  const loadedChart = useRef("");
  const [values, setValues] = useState("");
  const [secrets, setSecrets] = useState<SecretRow[]>([]);
  const [editing, setEditing] = useState(false);
  const [defaults, setDefaults] = useState<ChartDefaults>({ state: "loading" });

  const suffix = id.slice("app_".length);
  const release = `${name || "<名称>"}-${suffix}`;
  const [environmentId = "", namespace = ""] = scope.split("/");
  const chartValid = CHART_PATTERN.test(chartRef);

  // chart 地址和命名空间定下来后，经那个集群的 agent 读版本；读不到就手填
  useEffect(() => {
    if (!(CHART_PATTERN.test(chartRef) && environmentId && namespace)) {
      setVersions(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await chartVersionsAction({
        environmentId,
        namespace,
        chartRef,
      });
      if (stale) {
        return;
      }
      const list = result.success ? result.data : [];
      setVersions(list);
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
  }, [chartRef, environmentId, namespace]);

  const openEditor = () => {
    setEditing(true);
    if (!(chartValid && environmentId)) {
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
        ...(version && version !== NO_DEPLOY && { chartVersion: version }),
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
    const deployVersion =
      version && version !== NO_DEPLOY ? version : undefined;
    startTransition(async () => {
      const created = await createAppAction({
        id,
        name,
        chartRef,
        environmentId,
        namespace,
        values,
      });
      if (!created.success) {
        toast.error(created.error.message);
        return;
      }
      const secretProblem = await saveSecrets(
        created.data.key,
        environmentId,
        secrets.filter((row) => row.name)
      );
      if (secretProblem) {
        toast.error(`应用已创建，但 Secret 没有保存：${secretProblem}`);
        router.push(`/apps/${id}?tab=config`);
        return;
      }
      if (deployVersion) {
        const deployed = await deployAppAction({
          id,
          chartVersion: deployVersion,
        });
        if (deployed.success) {
          toast.success("应用已创建，已下发部署");
        } else {
          toast.error(`应用已创建，但部署没有下发：${deployed.error.message}`);
        }
      } else {
        toast.success("应用已创建");
      }
      router.push(`/apps/${id}`);
    });
  };

  const valueLines = values.trim() === "" ? [] : values.split("\n");

  return (
    <div className="mt-6 rounded-lg border">
      <Tabs onValueChange={setTab} value={tab}>
        <TabsList className="m-4 mb-0">
          <TabsTrigger value="basic">基本信息</TabsTrigger>
          <TabsTrigger value="values">Helm values（可选）</TabsTrigger>
          <TabsTrigger value="secrets">Secrets（可选）</TabsTrigger>
        </TabsList>

        <TabsContent className="space-y-5 p-5" value="basic">
          <div className="space-y-2">
            <Label htmlFor="app-name">应用名称</Label>
            <Input
              id="app-name"
              onChange={(event) => setName(event.target.value)}
              placeholder="如 chongming-uat"
              value={name}
            />
            <Hint>
              小写字母、数字和连字符。可以和已有应用重名，系统用自动生成的 id{" "}
              <span className="font-mono text-foreground">{id}</span> 区分。
            </Hint>
          </div>
          <div className="space-y-2">
            <Label htmlFor="chart-ref">Chart 地址</Label>
            <Input
              className="font-mono"
              id="chart-ref"
              onChange={(event) => setChartRef(event.target.value.trim())}
              placeholder="oci://仓库地址/路径/chart 名"
              value={chartRef}
            />
            <Hint>
              helm chart 在 OCI 仓库里的地址，以 oci://
              开头。哪家的仓库都可以，只要目标集群能访问到；需要登录的，在「凭证与
              Secrets」里给这个命名空间加仓库凭证。
            </Hint>
          </div>
          <div className="space-y-2">
            <Label htmlFor="app-scope">集群与命名空间</Label>
            <Select onValueChange={setScope} value={scope}>
              <SelectTrigger className="w-full font-mono" id="app-scope">
                <SelectValue placeholder="没有可用的集群" />
              </SelectTrigger>
              <SelectContent>
                {groupByCluster(namespaces).map(([cluster, items]) => (
                  <SelectGroup key={cluster}>
                    <SelectLabel>
                      {cluster}
                      {items[0]?.online ? "" : "（agent 离线）"}
                    </SelectLabel>
                    {items.map((item) => (
                      <SelectItem
                        className="font-mono"
                        key={scopeValue(item)}
                        value={scopeValue(item)}
                      >
                        {item.environmentId} / {item.name}
                        {item.kind === "personal" ? "（个人）" : ""}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <Hint>
              应用装到哪个集群的哪个命名空间。默认是你的个人命名空间。创建后不能更换，要换就新建另一个应用。集群里的资源名都以{" "}
              <span className="font-mono text-foreground">{release}</span>{" "}
              开头。
            </Hint>
          </div>
          <VersionField
            onChange={setVersion}
            version={version}
            versions={versions}
          />
        </TabsContent>

        <TabsContent className="space-y-3 p-5" value="values">
          <Hint>
            覆盖 chart 默认值的 YAML，可以留空，留空就全部用 chart
            的默认值。创建后在「配置」里还能改。
          </Hint>
          <div className="rounded-md border">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <span className="text-muted-foreground text-sm">
                {valueLines.length === 0
                  ? "还没有覆盖值"
                  : `${valueLines.length} 行`}
              </span>
              <Button onClick={openEditor} size="sm" variant="outline">
                <Maximize2Icon />
                打开编辑器
              </Button>
            </div>
            <pre className="min-h-24 overflow-auto p-3 font-mono text-xs leading-5">
              {valueLines.length === 0
                ? "# 全部使用 chart 的默认值"
                : valueLines.slice(0, PREVIEW_LINES).join("\n") +
                  (valueLines.length > PREVIEW_LINES ? "\n…" : "")}
            </pre>
          </div>
        </TabsContent>

        <TabsContent className="p-5" value="secrets">
          <SecretsFields
            onChange={setSecrets}
            rows={secrets}
            secretName={`${release}-cyclops-secrets`}
          />
        </TabsContent>
      </Tabs>

      <div className="flex justify-end gap-2 border-t px-5 py-4">
        <Button asChild variant="outline">
          <Link href="/apps">取消</Link>
        </Button>
        <Button disabled={pending} onClick={submit}>
          {version && version !== NO_DEPLOY ? "创建并部署" : "创建"}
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
        subtitle={`${name || "新应用"} · ${chartRef || "还没填 chart"}${version && version !== NO_DEPLOY ? ` ${version}` : ""}`}
      />
    </div>
  );
}
