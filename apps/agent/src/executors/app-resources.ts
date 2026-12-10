import { createHash } from "node:crypto";

import { nameSchema, type Target } from "@repo/agent-protocol";
import { parseAllDocuments } from "yaml";
import z from "zod";

import { runOrThrow } from "../exec";
import { AGENT_LABEL } from "./agent-label";
import type { LogFn } from "./types";

const APP_LABEL = "cyclops.36node.com/app";
const MANAGED_LABEL = "cyclops.36node.com/managed";
const ORDINAL = /^(0|[1-9][0-9]*)$/;
const resourceNameSchema = z
  .string()
  .max(253)
  .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$|^[a-z0-9]$/);
const metadataSchema = z.object({
  name: resourceNameSchema,
  uid: z.string().optional(),
  resourceVersion: z.string().optional(),
  labels: z.record(z.string(), z.string()).default({}),
  annotations: z.record(z.string(), z.string()).default({}),
});
const resourceSchema = z.object({
  kind: z.string(),
  metadata: metadataSchema,
  spec: z
    .object({
      volumeClaimTemplates: z
        .array(z.object({ metadata: z.object({ name: nameSchema }) }))
        .default([]),
    })
    .optional(),
});
const inventorySchema = z.object({
  deleting: z.boolean().default(false),
  appId: nameSchema,
  release: nameSchema,
  namespace: nameSchema,
  claims: z.array(
    z.object({ name: resourceNameSchema, uid: z.string().min(1) })
  ),
  secrets: z
    .array(z.object({ name: resourceNameSchema, uid: z.string().min(1) }))
    .default([]),
  templates: z.array(z.object({ statefulSet: nameSchema, claim: nameSchema })),
});
type Inventory = z.infer<typeof inventorySchema>;
const configMapSchema = z.object({
  metadata: metadataSchema,
  data: z.record(z.string(), z.string()),
});

/** Exact template + StatefulSet + numeric ordinal; never a release prefix match. */
export function isStatefulClaim(
  name: string,
  statefulSet: string,
  claim: string
): boolean {
  const prefix = `${claim}-${statefulSet}-`;
  return name.startsWith(prefix) && ORDINAL.test(name.slice(prefix.length));
}

/** A durable UID inventory survives Helm uninstall and agent restarts. */
export function createAppResourceStore(options: {
  kubectlContext: string[];
  helmContext: string[];
  agentId: string;
}) {
  const kube = (target: Target, args: string[]) => [
    ...options.kubectlContext,
    ...args,
    "-n",
    target.namespace,
  ];
  const inventoryName = (appId: string) =>
    `cyclops-resources-${createHash("sha256").update(appId).digest("hex").slice(0, 24)}`;

  async function read(target: Target, appId: string) {
    const result = await runOrThrow(
      "kubectl",
      kube(target, [
        "get",
        "configmap",
        inventoryName(appId),
        "--ignore-not-found",
        "-o",
        "json",
      ])
    );
    if (!result.stdout.trim()) {
      return null;
    }
    const object = configMapSchema.parse(JSON.parse(result.stdout));
    if (
      object.metadata.labels[APP_LABEL] !== appId ||
      object.metadata.labels[AGENT_LABEL] !== options.agentId
    ) {
      throw new Error("应用资源归属清单不属于当前应用或 agent");
    }
    const inventory = inventorySchema.parse(
      JSON.parse(object.data.inventory ?? "null")
    );
    if (
      inventory.appId !== appId ||
      inventory.release !== target.release ||
      inventory.namespace !== target.namespace
    ) {
      throw new Error("应用资源归属清单目标不匹配");
    }
    return { object, inventory };
  }

  async function write(
    target: Target,
    appId: string,
    inventory: Inventory,
    old: Awaited<ReturnType<typeof read>>
  ) {
    const object = {
      apiVersion: "v1",
      kind: "ConfigMap",
      metadata: {
        name: inventoryName(appId),
        namespace: target.namespace,
        ...(old && { resourceVersion: old.object.metadata.resourceVersion }),
        labels: {
          [MANAGED_LABEL]: "true",
          [APP_LABEL]: appId,
          [AGENT_LABEL]: options.agentId,
        },
      },
      data: { inventory: JSON.stringify(inventory) },
    };
    await runOrThrow(
      "kubectl",
      [...options.kubectlContext, old ? "replace" : "create", "-f", "-"],
      { input: JSON.stringify(object) }
    );
  }

  async function installed(target: Target) {
    const result = await runOrThrow("helm", [
      ...options.helmContext,
      "list",
      "-n",
      target.namespace,
      "--all",
      "--filter",
      `^${target.release}$`,
      "-o",
      "json",
    ]);
    return z.array(z.unknown()).parse(JSON.parse(result.stdout)).length > 0;
  }

  async function manifestClaims(target: Target, inventory: Inventory) {
    const direct = new Set<string>();
    const manifest = await runOrThrow(
      "helm",
      [
        ...options.helmContext,
        "get",
        "manifest",
        target.release,
        "-n",
        target.namespace,
      ],
      { sensitiveOutput: true }
    );
    for (const doc of parseAllDocuments(manifest.stdout)) {
      const raw: unknown = doc.toJS();
      if (raw === null) {
        continue;
      }
      const resource = resourceSchema.parse(raw);
      if (resource.kind === "PersistentVolumeClaim") {
        direct.add(resource.metadata.name);
      }
      if (resource.kind === "StatefulSet") {
        await recordTemplates(target, resource, inventory);
      }
      if (resource.kind === "Secret") {
        await recordSecret(target, resource.metadata.name, inventory);
      }
    }
    return direct;
  }

  async function recordSecret(
    target: Target,
    name: string,
    inventory: Inventory
  ) {
    const live = await runOrThrow(
      "kubectl",
      kube(target, ["get", "secret", name, "--ignore-not-found", "-o", "json"]),
      { sensitiveOutput: true }
    );
    if (!live.stdout.trim()) {
      return;
    }
    const { metadata } = z
      .object({ metadata: metadataSchema })
      .parse(JSON.parse(live.stdout));
    assertHelmOwner(metadata, target);
    const known = inventory.secrets.find((entry) => entry.name === name);
    if (!metadata.uid || (known && known.uid !== metadata.uid)) {
      throw new Error(`Secret ${name} UID 变化，拒绝接管`);
    }
    if (!known) {
      inventory.secrets.push({ name, uid: metadata.uid });
    }
  }

  async function recordTemplates(
    target: Target,
    resource: z.infer<typeof resourceSchema>,
    inventory: Inventory
  ) {
    const live = await runOrThrow(
      "kubectl",
      kube(target, [
        "get",
        "statefulset",
        resource.metadata.name,
        "--ignore-not-found",
        "-o",
        "json",
      ])
    );
    if (!live.stdout.trim()) {
      return;
    }
    const object = resourceSchema.parse(JSON.parse(live.stdout));
    assertHelmOwner(object.metadata, target);
    for (const claim of resource.spec?.volumeClaimTemplates ?? []) {
      const exists = inventory.templates.some(
        (entry) =>
          entry.statefulSet === resource.metadata.name &&
          entry.claim === claim.metadata.name
      );
      if (!exists) {
        inventory.templates.push({
          statefulSet: resource.metadata.name,
          claim: claim.metadata.name,
        });
      }
    }
  }

  function assertHelmOwner(
    metadata: z.infer<typeof metadataSchema>,
    target: Target
  ) {
    if (
      metadata.annotations["meta.helm.sh/release-name"] !== target.release ||
      metadata.annotations["meta.helm.sh/release-namespace"] !==
        target.namespace
    ) {
      throw new Error(`资源 ${metadata.name} 缺少当前 release 的归属证据`);
    }
  }

  function assertClaimOwner(
    metadata: z.infer<typeof metadataSchema>,
    inventory: Inventory
  ) {
    const known = inventory.claims.find(
      (claim) => claim.name === metadata.name
    );
    if (known?.uid !== undefined && known.uid !== metadata.uid) {
      throw new Error(`PVC ${metadata.name} 已重建，UID 不匹配，拒绝接管`);
    }
    for (const [actual, expected] of [
      [metadata.labels[APP_LABEL], inventory.appId],
      [metadata.labels[AGENT_LABEL], options.agentId],
      [metadata.annotations["meta.helm.sh/release-name"], inventory.release],
    ]) {
      if (actual && actual !== expected) {
        throw new Error(`PVC ${metadata.name} 属于其他应用、agent 或 release`);
      }
    }
    if (!metadata.uid) {
      throw new Error(`PVC ${metadata.name} 缺少 UID`);
    }
    if (!known) {
      inventory.claims.push({ name: metadata.name, uid: metadata.uid });
    }
  }

  async function markClaim(
    target: Target,
    metadata: z.infer<typeof metadataSchema>,
    inventory: Inventory,
    direct: Set<string>
  ) {
    const known = inventory.claims.some(
      (claim) => claim.name === metadata.name
    );
    const generated = inventory.templates.some((entry) =>
      isStatefulClaim(metadata.name, entry.statefulSet, entry.claim)
    );
    if (!(direct.has(metadata.name) || generated || known)) {
      return;
    }
    if (!known && direct.has(metadata.name)) {
      assertHelmOwner(metadata, target);
    }
    assertClaimOwner(metadata, inventory);
    const labels = {
      ...metadata.labels,
      [APP_LABEL]: inventory.appId,
      [AGENT_LABEL]: options.agentId,
    };
    await runOrThrow(
      "kubectl",
      kube(target, [
        "patch",
        "pvc",
        metadata.name,
        "--type=json",
        "-p",
        JSON.stringify([
          { op: "test", path: "/metadata/uid", value: metadata.uid },
          { op: "add", path: "/metadata/labels", value: labels },
        ]),
      ])
    );
  }

  async function capture(
    target: Target,
    appId: string,
    mode: "deploy" | "uninstall" | "cleanup" | "draft-cleanup" = "uninstall"
  ) {
    const old = await read(target, appId);
    const inventory: Inventory = old?.inventory ?? {
      appId,
      release: target.release,
      namespace: target.namespace,
      claims: [],
      secrets: [],
      templates: [],
      deleting: false,
    };
    const deleting = mode === "cleanup" || mode === "draft-cleanup";
    if (inventory.deleting && !deleting) {
      throw new Error("应用已开始删除，拒绝后续变更");
    }
    const present = await installed(target);
    if (!(present || old || mode === "deploy" || mode === "draft-cleanup")) {
      throw new Error(
        "release 已卸载且没有卷归属清单，需人工核对旧数据卷，拒绝自动清理"
      );
    }
    const direct = present
      ? await manifestClaims(target, inventory)
      : new Set<string>();
    const result = await runOrThrow(
      "kubectl",
      kube(target, ["get", "pvc", "-o", "json"])
    );
    const claims = z
      .object({ items: z.array(z.object({ metadata: metadataSchema })) })
      .parse(JSON.parse(result.stdout)).items;
    // Once Helm is gone, only the previously recorded UIDs are evidence.
    const candidates = present
      ? claims
      : claims.filter(({ metadata }) =>
          inventory.claims.some((entry) => entry.name === metadata.name)
        );
    for (const { metadata } of candidates) {
      await markClaim(target, metadata, inventory, direct);
    }
    inventory.deleting = deleting;
    await write(target, appId, inventory, old);
  }

  async function assertActive(target: Target, appId: string) {
    const old = await read(target, appId);
    if (old?.inventory.deleting) {
      throw new Error("应用正在删除，拒绝写入 Secret");
    }
  }

  async function cleanup(target: Target, appId: string, log: LogFn) {
    const saved = await read(target, appId);
    if (!saved) {
      throw new Error("缺少应用资源归属清单");
    }
    for (const claim of saved.inventory.claims) {
      const result = await runOrThrow(
        "kubectl",
        kube(target, [
          "get",
          "pvc",
          claim.name,
          "--ignore-not-found",
          "-o",
          "json",
        ])
      );
      if (!result.stdout.trim()) {
        continue;
      }
      const { metadata } = z
        .object({ metadata: metadataSchema })
        .parse(JSON.parse(result.stdout));
      if (
        metadata.uid !== claim.uid ||
        metadata.labels[APP_LABEL] !== appId ||
        metadata.labels[AGENT_LABEL] !== options.agentId
      ) {
        throw new Error(`PVC ${claim.name} 归属或 UID 已变化，拒绝删除`);
      }
      // DeleteOptions carries a UID precondition to close the read/delete race.
      await deleteResource(target, claim, "persistentvolumeclaims");
      log(`已清理 PVC ${claim.name}`);
    }
    await cleanupSecrets(target, saved.inventory, log);
  }

  async function cleanupSecrets(
    target: Target,
    inventory: Inventory,
    log: LogFn
  ) {
    for (const secret of inventory.secrets) {
      const result = await runOrThrow(
        "kubectl",
        kube(target, [
          "get",
          "secret",
          secret.name,
          "--ignore-not-found",
          "-o",
          "json",
        ]),
        { sensitiveOutput: true }
      );
      if (!result.stdout.trim()) {
        continue;
      }
      const { metadata } = z
        .object({ metadata: metadataSchema })
        .parse(JSON.parse(result.stdout));
      assertHelmOwner(metadata, target);
      if (metadata.uid !== secret.uid) {
        throw new Error(`Secret ${secret.name} UID 变化，拒绝删除`);
      }
      await deleteResource(target, secret, "secrets");
      log(`已清理 Secret ${secret.name}`);
    }
  }

  async function deleteResource(
    target: Target,
    claim: { name: string; uid: string },
    kind: "persistentvolumeclaims" | "secrets"
  ) {
    await runOrThrow(
      "kubectl",
      [
        ...options.kubectlContext,
        "delete",
        "--raw",
        `/api/v1/namespaces/${target.namespace}/${kind}/${claim.name}`,
        "-f",
        "-",
      ],
      {
        input: JSON.stringify({
          apiVersion: "v1",
          kind: "DeleteOptions",
          preconditions: { uid: claim.uid },
        }),
      }
    );
    await runOrThrow(
      "kubectl",
      kube(target, [
        "wait",
        "--for=delete",
        `${kind}/${claim.name}`,
        "--timeout=120s",
      ])
    );
  }

  return { capture, cleanup, assertActive };
}
