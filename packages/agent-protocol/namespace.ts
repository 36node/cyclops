import z from "zod";

import type { SecretContext } from "./secret";

/**
 * 命名空间级的 Secret（ADR-0004）：配一次，这个命名空间里的应用都能用。
 * 两种：共享 Secrets（多个应用共用的变量）和仓库凭证（拉取私有 chart 用）。
 * 值和应用的 Secret 一样，在录入的地方用集群公钥加密，只有那个集群的 agent 能解开。
 *
 * 这个文件不能依赖 Node 专有的模块：admin 的客户端组件直接引用它。
 */

/** 共享 Secrets 存进这个 K8s Secret，应用在 Helm values 里按这个名字引用 */
export const SHARED_SECRET_NAME = "shared-secrets";
/** 仓库凭证存进这个 K8s Secret（kubernetes.io/dockerconfigjson） */
export const REGISTRY_SECRET_NAME = "cyclops-registry-credentials";

/**
 * 命名空间级指令的 target 里 release 填这个占位值：
 * agent 的类型检查、受保护 namespace 检查和去重都挂在 target 上，这些指令只用到其中的 namespace
 */
export const NAMESPACE_TARGET_RELEASE = "cyclops-namespace";

export const namespaceTarget = (namespace: string) =>
  ({
    type: "helm",
    namespace,
    release: NAMESPACE_TARGET_RELEASE,
  }) as const;

/**
 * 命名空间模式（ADR-0011）：「前缀*」，如 my-app-pr-*。前缀以 - 结尾，不含 *。
 * 模式上录的共享 Secrets 和仓库凭证是模板，存在 agent 自己的命名空间里；
 * 部署到匹配的命名空间前，agent 把模板写进去。
 */
export const namespacePrefixSchema = z
  .string()
  .min(3, "前缀至少 3 个字符")
  .max(50, "前缀最多 50 个字符")
  .regex(
    /^[a-z0-9][a-z0-9-]*-$/,
    "模式写成「前缀*」，前缀只能包含小写字母、数字和 -，以 - 结尾"
  );

const NAMESPACE_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const PATTERN_SUFFIX = "*";

/** 前缀 → 模式的写法（my-app-pr- → my-app-pr-*） */
export const patternName = (prefix: string) => `${prefix}${PATTERN_SUFFIX}`;

/** 模式的写法 → 前缀；不是合法的模式返回 null */
export function parsePattern(text: string): string | null {
  if (!text.endsWith(PATTERN_SUFFIX)) {
    return null;
  }
  const prefix = text.slice(0, -PATTERN_SUFFIX.length);
  return namespacePrefixSchema.safeParse(prefix).success ? prefix : null;
}

/** 命名空间是否落在这个模式里：以前缀开头、后面还有字符、整个名字是合法的命名空间名 */
export function matchesPrefix(prefix: string, namespace: string): boolean {
  return (
    namespace.length > prefix.length &&
    namespace.startsWith(prefix) &&
    NAMESPACE_NAME.test(namespace)
  );
}

/**
 * 模板指令（带 template 字段）的 target.namespace 填这个占位值：模板存在哪由 agent 决定，
 * cyclops 不能借模板指令把 target 指到任意命名空间
 */
export const TEMPLATE_TARGET_NAMESPACE = "cyclops-template";

export const templateTarget = () => namespaceTarget(TEMPLATE_TARGET_NAMESPACE);

/**
 * 加密时的上下文。appId / release 用应用起不出来的名字（带 @），
 * 所以给应用加密的密文不能挪来当共享 Secret 或仓库凭证，反过来也不行
 */
const SHARED_SCOPE = "@shared-secrets";
const REGISTRY_SCOPE = "@registry-credentials";

export const sharedSecretContext = (
  envId: string,
  namespace: string,
  name: string
): SecretContext => ({
  envId,
  appId: SHARED_SCOPE,
  namespace,
  release: SHARED_SCOPE,
  name,
});

export const registryCredentialContext = (
  envId: string,
  namespace: string,
  host: string
): SecretContext => ({
  envId,
  appId: REGISTRY_SCOPE,
  namespace,
  release: REGISTRY_SCOPE,
  name: host,
});

/** 仓库地址：主机名，可以带端口。不带协议和路径 */
export const registryHostSchema = z
  .string()
  .max(253)
  .regex(
    /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/,
    "仓库地址只填主机名，可以带端口，如 ghcr.io 或 registry.example.com:5000"
  );

export const registryUsernameSchema = z
  .string()
  .min(1, "用户名不能为空")
  .max(255)
  .regex(/^[^\s:]+$/, "用户名里不能有空白和冒号");

const CHART_HOST = /^oci:\/\/([^/]+)\//;

/**
 * chart 地址里的仓库地址（主机名加端口，小写）。cyclops 和 agent 都用这一个函数，
 * 凭证只按它整串相等来匹配：前缀或子串匹配会把凭证发给名字相近的别的仓库
 */
export function chartRegistryHost(chartRef: string): string | null {
  const host = CHART_HOST.exec(chartRef)?.[1]?.toLowerCase();
  return host && registryHostSchema.safeParse(host).success ? host : null;
}

/** 一个命名空间里现有的命名空间级 Secret（不含值），放在指令结果的 output 里 */
export const namespaceSecretsSchema = z.object({
  shared: z.array(z.string()),
  registry: z.array(z.object({ host: z.string(), username: z.string() })),
});
export type NamespaceSecrets = z.infer<typeof namespaceSecretsSchema>;

const CHART_LOCATION =
  /^oci:\/\/[^/]+\/([a-z0-9]+(?:[._-]+[a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-]+[a-z0-9]+)*)*)$/;

/** chart 地址拆成仓库地址和仓库里的路径（`oci://host/a/b` → host、`a/b`）；不合规的返回 null */
export function chartLocation(
  chartRef: string
): { host: string; repository: string } | null {
  const host = chartRegistryHost(chartRef);
  const repository = CHART_LOCATION.exec(chartRef)?.[1];
  return host && repository ? { host, repository } : null;
}

/** 版本号：主.次.修订，可以带预发布后缀。仓库里的 latest、签名之类的标签不算 */
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const NUMERIC = /^\d+$/;

/** 预发布后缀里的一段：数字按大小比，数字排在字母前面 */
function compareIdentifier(x: string, y: string): number {
  if (x === y) {
    return 0;
  }
  const [xNumeric, yNumeric] = [NUMERIC.test(x), NUMERIC.test(y)];
  if (xNumeric && yNumeric) {
    return Number(x) - Number(y);
  }
  if (xNumeric !== yNumeric) {
    return xNumeric ? -1 : 1;
  }
  return x < y ? -1 : 1;
}

function comparePrerelease(a: string | undefined, b: string | undefined) {
  // 正式版本排在它的预发布版本之后
  if (a === undefined || b === undefined) {
    return Number(a === undefined) - Number(b === undefined);
  }
  const left = a.split(".");
  const right = b.split(".");
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    const diff = compareIdentifier(left[i] ?? "", right[i] ?? "");
    if (diff !== 0) {
      return diff;
    }
  }
  return left.length - right.length;
}

type ParsedVersion = {
  tag: string;
  core: [number, number, number];
  prerelease: string | undefined;
};

function parseVersion(tag: string): ParsedVersion | null {
  const match = VERSION.exec(tag);
  return match
    ? {
        tag,
        core: [Number(match[1]), Number(match[2]), Number(match[3])],
        prerelease: match[4],
      }
    : null;
}

/** 正数：a 比 b 新 */
function compareParsed(a: ParsedVersion, b: ParsedVersion): number {
  for (let i = 0; i < a.core.length; i += 1) {
    const diff = (a.core[i] ?? 0) - (b.core[i] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return comparePrerelease(a.prerelease, b.prerelease);
}

/**
 * 版本属于哪一组。只有同组之间才比新旧：
 * - ""：正式版本，不带后缀（3.12.0）
 * - 名字：后缀是「名字.编号」的预发布版本，组名是去掉编号剩下的部分，不带前面的版本号
 *   （3.13.0-rc.1 和 3.14.0-rc.1 都是 rc，3.2.0-pilot.2 是 pilot）
 * - null：其他带后缀的，都当成某一次构建（3.12.0-sha-0123456、0.0.0-main）。
 *   后缀里没有先后信息，按版本号排出来的顺序不代表新旧，所以不参与比较。
 *   认不出来的版本号（手填的）也算这一种。
 */
export function versionGroup(version: string): string | null {
  const parsed = parseVersion(version);
  return parsed ? groupOf(parsed.prerelease) : null;
}

const NUMBERED = /^(.+)\.\d+$/;

function groupOf(prerelease: string | undefined): string | null {
  if (prerelease === undefined) {
    return "";
  }
  return NUMBERED.exec(prerelease)?.[1] ?? null;
}

/** 列表里各留多少个：构建多，不能把正式版本挤出列表 */
const MAX_RELEASES = 50;
const MAX_PER_PRERELEASE_GROUP = 20;
const MAX_PRERELEASES = 50;
const MAX_BUILDS = 50;
export const MAX_CHART_VERSIONS = MAX_RELEASES + MAX_PRERELEASES + MAX_BUILDS;

/** 从仓库的标签里挑出版本号，新的在前；正式版本、预发布、构建各有上限 */
export function pickChartVersions(tags: readonly string[]): string[] {
  const parsed = [...new Set(tags)].flatMap((tag) => parseVersion(tag) ?? []);
  parsed.sort((a, b) => compareParsed(b, a));
  const perGroup = new Map<string, number>();
  let [releases, prereleases, builds] = [0, 0, 0];
  return parsed
    .filter((item) => {
      const group = groupOf(item.prerelease);
      if (group === "") {
        releases += 1;
        return releases <= MAX_RELEASES;
      }
      if (group === null) {
        builds += 1;
        return builds <= MAX_BUILDS;
      }
      const seen = perGroup.get(group) ?? 0;
      if (seen >= MAX_PER_PRERELEASE_GROUP || prereleases >= MAX_PRERELEASES) {
        return false;
      }
      perGroup.set(group, seen + 1);
      prereleases += 1;
      return true;
    })
    .map((item) => item.tag);
}

/** chart.versions 指令结果的 output */
export const chartVersionsSchema = z
  .array(z.string().regex(VERSION))
  .max(MAX_CHART_VERSIONS);

/**
 * 拿当前版本和列表里同组的比（versions 是 pickChartVersions 的结果，新的在前）。
 * - latest：同组里最新的；当前是构建时没有可比的，为 null。还没部署过的按正式版本算。
 * - behind：同组里有几个比当前新；当前不在列表里、或者不参与比较时为 null。
 * - upgrade：同组里有比当前新的才有值。
 */
export function compareChartVersion(
  current: string | null | undefined,
  versions: readonly string[]
): { latest: string | null; behind: number | null; upgrade: string | null } {
  const group = current ? versionGroup(current) : "";
  if (group === null) {
    return { latest: null, behind: null, upgrade: null };
  }
  const peers = versions.filter((item) => versionGroup(item) === group);
  const latest = peers[0] ?? null;
  if (!(current && latest)) {
    return { latest, behind: null, upgrade: null };
  }
  const index = peers.indexOf(current);
  const [mine, newest] = [parseVersion(current), parseVersion(latest)];
  const newer = mine && newest ? compareParsed(newest, mine) > 0 : false;
  return {
    latest,
    behind: index >= 0 ? index : null,
    upgrade: newer ? latest : null,
  };
}

export type ChartVersionAction = "redeploy" | "upgrade" | "deploy" | "rollback";

/**
 * 版本表里每一行该做什么。只有和当前版本同组的才分新旧：
 * 同组里最新的是「升级」，比当前旧的是「回滚」，当前这个是「重新部署」；
 * 其他一律是「部署这个版本」（别的组、构建、同组里夹在中间的、还没部署过）。
 */
export function chartVersionActions(
  current: string | null | undefined,
  versions: readonly string[]
): Map<string, ChartVersionAction> {
  const actions = new Map<string, ChartVersionAction>(
    versions.map((version) => [version, "deploy"])
  );
  if (!current) {
    return actions;
  }
  const group = versionGroup(current);
  if (group !== null) {
    const peers = versions.filter((item) => versionGroup(item) === group);
    const index = peers.indexOf(current);
    for (const older of index >= 0 ? peers.slice(index + 1) : []) {
      actions.set(older, "rollback");
    }
    const { upgrade } = compareChartVersion(current, versions);
    if (upgrade) {
      actions.set(upgrade, "upgrade");
    }
  }
  if (actions.has(current)) {
    actions.set(current, "redeploy");
  }
  return actions;
}

/**
 * 版本列表重新读回来之后，表单里该选哪个版本。
 * - chart 换了：选最新的正式版本；读不到列表时保留手填的，但上一个 chart 列表里选的不带过来。
 * - chart 没换（只是换了集群或命名空间）：不动用户已经定的，除非它不在新列表里。
 * keep 里的值（比如「先不部署」）永远保留。
 */
export function chooseChartVersion(input: {
  current: string;
  versions: readonly string[];
  chartChanged: boolean;
  /** 当前值是不是从上一份列表里选的 */
  pickedFromList: boolean;
  keep?: readonly string[];
}): string {
  const { current, versions, chartChanged, pickedFromList } = input;
  if (input.keep?.includes(current)) {
    return current;
  }
  // 默认选最新的正式版本；仓库里没有正式版本时退回列表第一个
  const latest = compareChartVersion(null, versions).latest ?? versions[0];
  if (latest === undefined) {
    return chartChanged && pickedFromList ? "" : current;
  }
  return !chartChanged && versions.includes(current) ? current : latest;
}

/** Full namespace registry snapshot; version also fences ownership transfers. */
export const registrySnapshotSchema = z
  .array(
    z.object({
      host: registryHostSchema,
      username: registryUsernameSchema,
      password: z.string().min(1).max(16_384),
    })
  )
  .max(200)
  .superRefine((entries, ctx) => {
    if (new Set(entries.map((entry) => entry.host)).size !== entries.length) {
      ctx.addIssue({ code: "custom", message: "仓库地址不能重复" });
    }
  });
export type RegistrySnapshot = z.infer<typeof registrySnapshotSchema>;
export const registrySyncContext = (
  envId: string,
  namespace: string,
  owner: string,
  version: number
): SecretContext => ({
  envId,
  namespace,
  appId: "@account-registry",
  release: "@account-registry",
  name: JSON.stringify([owner, version]),
});
