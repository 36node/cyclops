import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Snapshot, Workload } from "@repo/agent-protocol";
import { parseAllDocuments } from "yaml";

import { run, runOrThrow } from "../exec";
import type { Executor } from "./types";

/** cyclops 部署的 release 都带这个标签，agent 据此发现自己管理的目标（不需要本地状态） */
const MANAGED_LABEL = "cyclops.36node.com/managed=true";

const WORKLOAD_KINDS = new Set(["Deployment", "StatefulSet", "DaemonSet"]);

type HelmExecutorOptions = {
  /** 不在集群内运行时使用的 kube context；集群内留空，用 ServiceAccount */
  kubeContext?: string;
  plainHttp: boolean;
};

type KubeWorkload = {
  kind: string;
  metadata: { name: string };
  spec?: { replicas?: number };
  status?: {
    readyReplicas?: number;
    numberReady?: number;
    desiredNumberScheduled?: number;
  };
};

function toWorkload(item: KubeWorkload): Workload {
  if (item.kind === "DaemonSet") {
    return {
      name: item.metadata.name,
      kind: item.kind,
      ready: item.status?.numberReady ?? 0,
      desired: item.status?.desiredNumberScheduled ?? 0,
    };
  }
  return {
    name: item.metadata.name,
    kind: item.kind,
    ready: item.status?.readyReplicas ?? 0,
    desired: item.spec?.replicas ?? 1,
  };
}

export function createHelmExecutor(options: HelmExecutorOptions): Executor {
  const helmContext = options.kubeContext
    ? ["--kube-context", options.kubeContext]
    : [];
  const kubectlContext = options.kubeContext
    ? ["--context", options.kubeContext]
    : [];

  /** release 渲染出的工作负载（kind/name），从 helm manifest 解析 */
  async function listManifestWorkloads(
    release: string,
    namespace: string
  ): Promise<string[]> {
    const { stdout } = await runOrThrow("helm", [
      ...helmContext,
      "get",
      "manifest",
      release,
      "-n",
      namespace,
    ]);
    const refs: string[] = [];
    for (const doc of parseAllDocuments(stdout)) {
      const resource = doc.toJS() as {
        kind?: string;
        metadata?: { name?: string };
      } | null;
      if (
        resource?.kind &&
        resource.metadata?.name &&
        WORKLOAD_KINDS.has(resource.kind)
      ) {
        refs.push(`${resource.kind.toLowerCase()}/${resource.metadata.name}`);
      }
    }
    return refs;
  }

  return {
    type: "helm",

    async deploy(target, log) {
      if (target.type !== "helm") {
        throw new Error("helm 执行器只能部署 helm 目标");
      }
      const dir = await mkdtemp(join(tmpdir(), "cyclops-helm-"));
      try {
        const valuesFile = join(dir, "values.json");
        await writeFile(valuesFile, JSON.stringify(target.values));

        const args = [
          ...helmContext,
          "upgrade",
          "--install",
          target.release,
          target.chart.ref,
          "--version",
          target.chart.version,
          "-n",
          target.namespace,
          "--create-namespace",
          "--labels",
          MANAGED_LABEL,
          "-f",
          valuesFile,
        ];
        if (options.plainHttp) {
          args.push("--plain-http");
        }
        log(
          `helm upgrade --install ${target.release} ${target.chart.ref}@${target.chart.version} -n ${target.namespace}`
        );
        await runOrThrow("helm", args, { onLine: log });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },

    async uninstall(target, log) {
      if (target.type !== "helm") {
        throw new Error("helm 执行器只能卸载 helm 目标");
      }
      log(`helm uninstall ${target.release} -n ${target.namespace}`);
      await runOrThrow(
        "helm",
        [
          ...helmContext,
          "uninstall",
          target.release,
          "-n",
          target.namespace,
          "--ignore-not-found",
          "--wait",
        ],
        { onLine: log }
      );
    },

    async list() {
      const { stdout } = await runOrThrow("helm", [
        ...helmContext,
        "list",
        "--all-namespaces",
        "--selector",
        MANAGED_LABEL,
        "-o",
        "json",
      ]);
      const releases = JSON.parse(stdout) as {
        name: string;
        namespace: string;
      }[];
      return releases.map((release) => ({
        type: "helm" as const,
        release: release.name,
        namespace: release.namespace,
      }));
    },

    async status(target): Promise<Snapshot> {
      if (target.type !== "helm") {
        throw new Error("helm 执行器只能查询 helm 目标");
      }
      const status = await run("helm", [
        ...helmContext,
        "status",
        target.release,
        "-n",
        target.namespace,
        "-o",
        "json",
      ]);
      if (status.code !== 0) {
        if (status.stderr.includes("not found")) {
          return { installed: false, workloads: [] };
        }
        throw new Error(`helm status 失败: ${status.stderr.trim()}`);
      }
      const revision = (JSON.parse(status.stdout) as { version?: number })
        .version;

      const refs = await listManifestWorkloads(
        target.release,
        target.namespace
      );
      if (refs.length === 0) {
        return { installed: true, revision, workloads: [] };
      }

      const { stdout } = await runOrThrow("kubectl", [
        ...kubectlContext,
        "get",
        ...refs,
        "-n",
        target.namespace,
        "-o",
        "json",
      ]);
      const parsed = JSON.parse(stdout) as
        | KubeWorkload
        | { items: KubeWorkload[] };
      const items = "items" in parsed ? parsed.items : [parsed];

      return { installed: true, revision, workloads: items.map(toWorkload) };
    },
  };
}
