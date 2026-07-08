import type {
  CoreV1Event,
  V1Container,
  V1CronJob,
  V1Deployment,
  V1EnvFromSource,
  V1EnvVar,
  V1LabelSelector,
  V1PodTemplateSpec,
  V1Probe,
  V1StatefulSet,
  V1Toleration,
  V1Volume,
  V1VolumeMount,
} from "@kubernetes/client-node";

import {
  getKubernetesApplicationClients,
  isKubernetesNotFoundError,
} from "./client";
import type { KubernetesApplicationServiceRef } from "./types";

const EMPTY_PLACEHOLDER = "<none>";
const DISPLAY_TIMEZONE = "Asia/Shanghai";
const DISPLAY_TZ_OFFSET = "+0800";
const HEAD_WIDTH = 28;

const RFC1123_FORMATTER = new Intl.DateTimeFormat("en-US", {
  day: "2-digit",
  hour: "2-digit",
  hour12: false,
  minute: "2-digit",
  month: "short",
  second: "2-digit",
  timeZone: DISPLAY_TIMEZONE,
  weekday: "short",
  year: "numeric",
});

type DescribeWorkload =
  | { kind: "Deployment"; workload: V1Deployment }
  | { kind: "StatefulSet"; workload: V1StatefulSet }
  | { kind: "CronJob"; workload: V1CronJob };

function row(label: string, value: string, width = HEAD_WIDTH): string {
  return `${label}${" ".repeat(Math.max(1, width - label.length))}${value}`;
}

function toDate(value: Date | string | undefined | null): Date | undefined {
  if (!value) {
    return;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function formatRFC1123Z(value: Date | string | undefined | null): string {
  const date = toDate(value);
  if (!date) {
    return EMPTY_PLACEHOLDER;
  }
  const parts = RFC1123_FORMATTER.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("weekday")}, ${get("day")} ${get("month")} ${get("year")} ${hour}:${get("minute")}:${get("second")} ${DISPLAY_TZ_OFFSET}`;
}

function formatDuration(
  startedAt: Date | string | undefined | null,
  endedAt: Date = new Date()
): string {
  const start = toDate(startedAt);
  if (!start) {
    return EMPTY_PLACEHOLDER;
  }
  const seconds = Math.max(
    0,
    Math.floor((endedAt.getTime() - start.getTime()) / 1000)
  );
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  return `${Math.floor(hours / 24)}d`;
}

function indent(lines: string[], depth: number): string[] {
  const padding = " ".repeat(depth);
  return lines.map((line) => `${padding}${line}`);
}

function joinMap(map: Record<string, string> | undefined, sep = "="): string[] {
  const entries = Object.entries(map ?? {});
  if (entries.length === 0) {
    return [];
  }
  return entries
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}${sep}${value}`);
}

function pushMultilineField(
  lines: string[],
  label: string,
  values: string[]
): void {
  if (values.length === 0) {
    lines.push(row(label, EMPTY_PLACEHOLDER));
    return;
  }
  lines.push(row(label, values[0]));
  const padding = " ".repeat(HEAD_WIDTH);
  for (const value of values.slice(1)) {
    lines.push(`${padding}${value}`);
  }
}

function selectorToString(selector: V1LabelSelector | undefined): string {
  const labels = Object.entries(selector?.matchLabels ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`);
  const expressions = (selector?.matchExpressions ?? []).map((expression) => {
    const values = expression.values?.join(",") ?? "";
    return `${expression.key} ${expression.operator} (${values})`;
  });
  return [...labels, ...expressions].join(",") || EMPTY_PLACEHOLDER;
}

function formatIntOrString(value: unknown, fallback: string): string {
  if (value === undefined || value === null) {
    return fallback;
  }
  return String(value);
}

function formatRollingUpdateStrategy(
  strategy: NonNullable<V1Deployment["spec"]>["strategy"] | undefined
): string | undefined {
  if (strategy?.type !== "RollingUpdate" || !strategy.rollingUpdate) {
    return;
  }
  return `${formatIntOrString(
    strategy.rollingUpdate.maxUnavailable,
    "25%"
  )} max unavailable, ${formatIntOrString(
    strategy.rollingUpdate.maxSurge,
    "25%"
  )} max surge`;
}

function formatProbe(probe: V1Probe | undefined): string {
  if (!probe) {
    return EMPTY_PLACEHOLDER;
  }
  const segments: string[] = [];
  if (probe.httpGet) {
    const scheme = probe.httpGet.scheme ?? "HTTP";
    segments.push(
      `http-get ${scheme.toLowerCase()}://:${probe.httpGet.port ?? ""}${
        probe.httpGet.path ?? ""
      }`
    );
  } else if (probe.tcpSocket) {
    segments.push(`tcp-socket :${probe.tcpSocket.port}`);
  } else if (probe.exec) {
    segments.push(`exec [${probe.exec.command?.join(" ") ?? ""}]`);
  } else {
    segments.push("<unsupported>");
  }
  segments.push(`delay=${probe.initialDelaySeconds ?? 0}s`);
  segments.push(`timeout=${probe.timeoutSeconds ?? 1}s`);
  segments.push(`period=${probe.periodSeconds ?? 10}s`);
  segments.push(
    `#success=${probe.successThreshold ?? 1} #failure=${
      probe.failureThreshold ?? 3
    }`
  );
  return segments.join(" ");
}

function formatEnv(env: V1EnvVar): string {
  if (env.value !== undefined) {
    return `${env.name}: ${env.value}`;
  }
  if (env.valueFrom?.secretKeyRef) {
    const ref = env.valueFrom.secretKeyRef;
    return `${env.name}: <secret ${ref.name}/${ref.key}>`;
  }
  if (env.valueFrom?.configMapKeyRef) {
    const ref = env.valueFrom.configMapKeyRef;
    return `${env.name}: <configMap ${ref.name}/${ref.key}>`;
  }
  if (env.valueFrom?.fieldRef) {
    return `${env.name}: <field ${env.valueFrom.fieldRef.fieldPath}>`;
  }
  return `${env.name}: <unknown>`;
}

function formatEnvFrom(entry: V1EnvFromSource): string {
  const ref = entry.secretRef ?? entry.configMapRef;
  const name = ref?.name ?? "<unknown>";
  const kind = entry.secretRef ? "Secret" : "ConfigMap";
  const optional = ref?.optional ?? false;
  const prefix = entry.prefix ? ` prefix=${entry.prefix}` : "";
  return `${name}  ${kind}${prefix}  Optional: ${optional}`;
}

function formatVolumeMount(mount: V1VolumeMount): string {
  const flags = [mount.readOnly ? "ro" : "rw"];
  if (mount.subPath) {
    flags.push(`path=${JSON.stringify(mount.subPath)}`);
  }
  return `${mount.mountPath} from ${mount.name} (${flags.join(",")})`;
}

function pushResources(lines: string[], container: V1Container): void {
  const limits = container.resources?.limits;
  if (limits && Object.keys(limits).length > 0) {
    lines.push("Limits:");
    for (const [key, value] of Object.entries(limits)) {
      lines.push(`  ${key}: ${String(value)}`);
    }
  }
  const requests = container.resources?.requests;
  if (requests && Object.keys(requests).length > 0) {
    lines.push("Requests:");
    for (const [key, value] of Object.entries(requests)) {
      lines.push(`  ${key}: ${String(value)}`);
    }
  }
}

function pushCommandArgs(lines: string[], container: V1Container): void {
  if (container.command?.length) {
    lines.push("Command:");
    lines.push(...indent(container.command, 2));
  }
  if (container.args?.length) {
    lines.push("Args:");
    lines.push(...indent(container.args, 2));
  }
}

function buildContainerLines(container: V1Container): string[] {
  const lines: string[] = [
    `${container.name}:`,
    ...indent(
      [
        row("Image:", container.image ?? EMPTY_PLACEHOLDER, 14),
        row(
          "Port:",
          container.ports?.length
            ? container.ports
                .map(
                  (port) => `${port.containerPort}/${port.protocol ?? "TCP"}`
                )
                .join(", ")
            : EMPTY_PLACEHOLDER,
          14
        ),
        row(
          "Host Port:",
          container.ports?.length
            ? container.ports
                .map(
                  (port) => `${port.hostPort ?? 0}/${port.protocol ?? "TCP"}`
                )
                .join(", ")
            : EMPTY_PLACEHOLDER,
          14
        ),
      ],
      2
    ),
  ];

  const detailLines: string[] = [];
  pushCommandArgs(detailLines, container);
  pushResources(detailLines, container);
  if (container.livenessProbe) {
    detailLines.push(`Liveness:  ${formatProbe(container.livenessProbe)}`);
  }
  if (container.readinessProbe) {
    detailLines.push(`Readiness: ${formatProbe(container.readinessProbe)}`);
  }
  if (container.startupProbe) {
    detailLines.push(`Startup:   ${formatProbe(container.startupProbe)}`);
  }
  if (container.envFrom?.length) {
    detailLines.push("Environment Variables from:");
    detailLines.push(...indent(container.envFrom.map(formatEnvFrom), 2));
  }
  detailLines.push("Environment:");
  detailLines.push(
    ...(container.env?.length
      ? indent(container.env.map(formatEnv), 2)
      : ["  <none>"])
  );
  detailLines.push("Mounts:");
  detailLines.push(
    ...(container.volumeMounts?.length
      ? indent(container.volumeMounts.map(formatVolumeMount), 2)
      : ["  <none>"])
  );
  lines.push(...indent(detailLines, 2));
  return lines;
}

function formatVolume(volume: V1Volume): string[] {
  const lines = [`${volume.name}:`];
  if (volume.configMap) {
    lines.push("  Type: ConfigMap (a volume populated by a ConfigMap)");
    lines.push(`  Name: ${volume.configMap.name ?? EMPTY_PLACEHOLDER}`);
    lines.push(`  Optional: ${volume.configMap.optional ?? false}`);
  } else if (volume.secret) {
    lines.push("  Type: Secret (a volume populated by a Secret)");
    lines.push(
      `  SecretName: ${volume.secret.secretName ?? EMPTY_PLACEHOLDER}`
    );
    lines.push(`  Optional: ${volume.secret.optional ?? false}`);
  } else if (volume.persistentVolumeClaim) {
    lines.push(
      "  Type: PersistentVolumeClaim (a reference to a PersistentVolumeClaim)"
    );
    lines.push(
      `  ClaimName: ${volume.persistentVolumeClaim.claimName ?? EMPTY_PLACEHOLDER}`
    );
    lines.push(`  ReadOnly: ${volume.persistentVolumeClaim.readOnly ?? false}`);
  } else if (volume.emptyDir) {
    lines.push("  Type: EmptyDir (a temporary directory)");
  } else if (volume.hostPath) {
    lines.push("  Type: HostPath (bare host directory volume)");
    lines.push(`  Path: ${volume.hostPath.path}`);
  } else {
    lines.push("  Type: <unsupported>");
  }
  return lines;
}

function buildVolumesBlock(volumes: V1Volume[] | undefined): string[] {
  if (!volumes?.length) {
    return ["Volumes:", "  <none>"];
  }
  const lines = ["Volumes:"];
  for (const volume of volumes) {
    lines.push(...indent(formatVolume(volume), 2));
  }
  return lines;
}

function formatToleration(toleration: V1Toleration): string {
  const key = toleration.key ?? "";
  const operator = toleration.operator ?? "Equal";
  const value = toleration.value ? `=${toleration.value}` : "";
  const effect = toleration.effect ? `:${toleration.effect}` : "";
  const seconds = toleration.tolerationSeconds
    ? ` for ${toleration.tolerationSeconds}s`
    : "";
  return `${key}${operator === "Exists" ? "" : value}${effect}${seconds}`;
}

function buildTemplateBlock(template: V1PodTemplateSpec | undefined): string[] {
  if (!template) {
    return ["Pod Template:", "  <none>"];
  }

  const lines = ["Pod Template:"];
  pushMultilineField(
    lines,
    "  Labels:",
    joinMap(template.metadata?.labels).map((value) => value)
  );
  pushMultilineField(
    lines,
    "  Annotations:",
    joinMap(template.metadata?.annotations, ": ")
  );
  lines.push(
    row("  Service Account:", template.spec?.serviceAccountName ?? "")
  );
  lines.push("  Containers:");
  if (template.spec?.containers?.length) {
    for (const container of template.spec.containers) {
      lines.push(...indent(buildContainerLines(container), 4));
    }
  } else {
    lines.push("    <none>");
  }
  if (template.spec?.initContainers?.length) {
    lines.push("  Init Containers:");
    for (const container of template.spec.initContainers) {
      lines.push(...indent(buildContainerLines(container), 4));
    }
  }
  lines.push(...indent(buildVolumesBlock(template.spec?.volumes), 2));
  pushMultilineField(
    lines,
    "  Node-Selectors:",
    joinMap(template.spec?.nodeSelector)
  );
  pushMultilineField(
    lines,
    "  Tolerations:",
    template.spec?.tolerations?.map(formatToleration) ?? []
  );
  return lines;
}

function buildDeploymentHead(deployment: V1Deployment): string[] {
  const spec = deployment.spec;
  const status = deployment.status;
  const lines = [
    row("Name:", deployment.metadata?.name ?? EMPTY_PLACEHOLDER),
    row("Namespace:", deployment.metadata?.namespace ?? EMPTY_PLACEHOLDER),
    row(
      "CreationTimestamp:",
      formatRFC1123Z(deployment.metadata?.creationTimestamp)
    ),
    row("Selector:", selectorToString(spec?.selector)),
    row(
      "Replicas:",
      `${spec?.replicas ?? 0} desired | ${status?.updatedReplicas ?? 0} updated | ${status?.replicas ?? 0} total | ${status?.availableReplicas ?? 0} available | ${status?.unavailableReplicas ?? 0} unavailable`
    ),
    row("StrategyType:", spec?.strategy?.type ?? EMPTY_PLACEHOLDER),
    row("MinReadySeconds:", String(spec?.minReadySeconds ?? 0)),
  ];
  const rollingUpdateStrategy = formatRollingUpdateStrategy(spec?.strategy);
  if (rollingUpdateStrategy) {
    lines.push(row("RollingUpdateStrategy:", rollingUpdateStrategy));
  }
  return lines;
}

function buildStatefulSetHead(statefulSet: V1StatefulSet): string[] {
  const spec = statefulSet.spec;
  const status = statefulSet.status;
  return [
    row("Name:", statefulSet.metadata?.name ?? EMPTY_PLACEHOLDER),
    row("Namespace:", statefulSet.metadata?.namespace ?? EMPTY_PLACEHOLDER),
    row(
      "CreationTimestamp:",
      formatRFC1123Z(statefulSet.metadata?.creationTimestamp)
    ),
    row("Selector:", selectorToString(spec?.selector)),
    row(
      "Labels:",
      joinMap(statefulSet.metadata?.labels).join(",") || EMPTY_PLACEHOLDER
    ),
    row(
      "Replicas:",
      `${spec?.replicas ?? 0} desired | ${status?.replicas ?? 0} total`
    ),
    row("Update Strategy:", spec?.updateStrategy?.type ?? EMPTY_PLACEHOLDER),
    row(
      "Pods Status:",
      `${status?.readyReplicas ?? 0} Running / ${status?.replicas ?? 0} Waiting`
    ),
  ];
}

function buildCronJobHead(cronJob: V1CronJob): string[] {
  const spec = cronJob.spec;
  return [
    row("Name:", cronJob.metadata?.name ?? EMPTY_PLACEHOLDER),
    row("Namespace:", cronJob.metadata?.namespace ?? EMPTY_PLACEHOLDER),
    row(
      "CreationTimestamp:",
      formatRFC1123Z(cronJob.metadata?.creationTimestamp)
    ),
    row("Schedule:", spec?.schedule ?? EMPTY_PLACEHOLDER),
    row("Concurrency Policy:", spec?.concurrencyPolicy ?? EMPTY_PLACEHOLDER),
    row("Suspend:", String(spec?.suspend ?? false)),
    row(
      "Successful Job History Limit:",
      String(spec?.successfulJobsHistoryLimit ?? EMPTY_PLACEHOLDER)
    ),
    row(
      "Failed Job History Limit:",
      String(spec?.failedJobsHistoryLimit ?? EMPTY_PLACEHOLDER)
    ),
    row(
      "Last Schedule Time:",
      formatRFC1123Z(cronJob.status?.lastScheduleTime)
    ),
    row(
      "Active Jobs:",
      cronJob.status?.active?.map((ref) => ref.name).join(",") ||
        EMPTY_PLACEHOLDER
    ),
  ];
}

function buildConditionsBlock(
  conditions:
    | NonNullable<V1Deployment["status"]>["conditions"]
    | NonNullable<V1StatefulSet["status"]>["conditions"]
): string[] {
  if (!conditions?.length) {
    return ["Conditions:", "  <none>"];
  }
  const lines = ["Conditions:"];
  lines.push("  Type          Status  Reason");
  for (const condition of conditions) {
    lines.push(
      `  ${(condition.type ?? "").padEnd(13)} ${(condition.status ?? "").padEnd(
        7
      )} ${condition.reason ?? ""}`
    );
    if (condition.message) {
      lines.push(`    Message: ${condition.message}`);
    }
  }
  return lines;
}

function buildEventsBlock(events: CoreV1Event[]): string[] {
  if (events.length === 0) {
    return ["Events:", "  <none>"];
  }
  const lines = ["Events:"];
  lines.push("  Type    Reason             Age   From               Message");
  for (const event of events) {
    const type = event.type ?? "";
    const reason = event.reason ?? "";
    const age = formatDuration(event.lastTimestamp ?? event.eventTime);
    const from = event.source?.component ?? event.reportingComponent ?? "";
    const message = event.message ?? "";
    lines.push(
      `  ${type.padEnd(7)} ${reason.padEnd(18)} ${age.padEnd(5)} ${from.padEnd(
        18
      )} ${message}`
    );
  }
  return lines;
}

function metadataBlock(workload: DescribeWorkload["workload"]): string[] {
  const lines: string[] = [];
  pushMultilineField(lines, "Labels:", joinMap(workload.metadata?.labels));
  pushMultilineField(
    lines,
    "Annotations:",
    joinMap(workload.metadata?.annotations, ": ")
  );
  return lines;
}

function formatDeployment(deployment: V1Deployment, events: CoreV1Event[]) {
  return [
    ...buildDeploymentHead(deployment),
    ...metadataBlock(deployment),
    "",
    ...buildTemplateBlock(deployment.spec?.template),
    "",
    ...buildConditionsBlock(deployment.status?.conditions),
    "",
    ...buildEventsBlock(events),
  ].join("\n");
}

function formatStatefulSet(statefulSet: V1StatefulSet, events: CoreV1Event[]) {
  return [
    ...buildStatefulSetHead(statefulSet),
    ...metadataBlock(statefulSet),
    "",
    ...buildTemplateBlock(statefulSet.spec?.template),
    "",
    ...buildConditionsBlock(statefulSet.status?.conditions),
    "",
    ...buildEventsBlock(events),
  ].join("\n");
}

function formatCronJob(cronJob: V1CronJob, events: CoreV1Event[]) {
  return [
    ...buildCronJobHead(cronJob),
    ...metadataBlock(cronJob),
    "",
    ...buildTemplateBlock(cronJob.spec?.jobTemplate.spec?.template),
    "",
    ...buildEventsBlock(events),
  ].join("\n");
}

async function listWorkloadEvents(input: {
  namespace: string;
  uid: string | undefined;
}): Promise<CoreV1Event[]> {
  if (!input.uid) {
    return [];
  }
  const { core } = getKubernetesApplicationClients();
  const result = await core.listNamespacedEvent({
    fieldSelector: `involvedObject.uid=${input.uid}`,
    namespace: input.namespace,
  });
  return result.items;
}

async function readWorkload(input: {
  namespace: string;
  service: KubernetesApplicationServiceRef;
}): Promise<DescribeWorkload | null> {
  const { apps, batch } = getKubernetesApplicationClients();
  try {
    if (input.service.type === "Deployment") {
      return {
        kind: "Deployment",
        workload: await apps.readNamespacedDeployment({
          name: input.service.name,
          namespace: input.namespace,
        }),
      };
    }
    if (input.service.type === "StatefulSet") {
      return {
        kind: "StatefulSet",
        workload: await apps.readNamespacedStatefulSet({
          name: input.service.name,
          namespace: input.namespace,
        }),
      };
    }
    return {
      kind: "CronJob",
      workload: await batch.readNamespacedCronJob({
        name: input.service.name,
        namespace: input.namespace,
      }),
    };
  } catch (error) {
    if (isKubernetesNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function readServiceDescribe(input: {
  namespace: string;
  service: KubernetesApplicationServiceRef;
}): Promise<{ text: string } | null> {
  const result = await readWorkload(input);
  if (!result) {
    return null;
  }
  const events = await listWorkloadEvents({
    namespace: input.namespace,
    uid: result.workload.metadata?.uid,
  });
  if (result.kind === "Deployment") {
    return { text: formatDeployment(result.workload, events) };
  }
  if (result.kind === "StatefulSet") {
    return { text: formatStatefulSet(result.workload, events) };
  }
  return { text: formatCronJob(result.workload, events) };
}
