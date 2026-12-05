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
export const MAX_CHART_VERSIONS = 50;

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

/** 从仓库的标签里挑出版本号，新的在前，最多 MAX_CHART_VERSIONS 个 */
export function pickChartVersions(tags: readonly string[]): string[] {
  const parsed = [...new Set(tags)].flatMap((tag) => {
    const match = VERSION.exec(tag);
    return match
      ? [
          {
            tag,
            core: [Number(match[1]), Number(match[2]), Number(match[3])],
            prerelease: match[4],
          },
        ]
      : [];
  });
  parsed.sort((a, b) => {
    for (let i = 0; i < a.core.length; i += 1) {
      const diff = (b.core[i] ?? 0) - (a.core[i] ?? 0);
      if (diff !== 0) {
        return diff;
      }
    }
    return comparePrerelease(b.prerelease, a.prerelease);
  });
  return parsed.slice(0, MAX_CHART_VERSIONS).map((item) => item.tag);
}

/** chart.versions 指令结果的 output */
export const chartVersionsSchema = z
  .array(z.string().regex(VERSION))
  .max(MAX_CHART_VERSIONS);

/**
 * 版本列表重新读回来之后，表单里该选哪个版本。
 * - chart 换了：选最新的；读不到列表时保留手填的，但上一个 chart 列表里选的不带过来。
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
  const latest = versions[0];
  if (latest === undefined) {
    return chartChanged && pickedFromList ? "" : current;
  }
  return !chartChanged && versions.includes(current) ? current : latest;
}
