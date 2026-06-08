import type {
  CoreV1Event,
  V1Container,
  V1ContainerStatus,
  V1EnvFromSource,
  V1EnvVar,
  V1Pod,
  V1Probe,
  V1Toleration,
  V1Volume,
  V1VolumeMount,
} from "@kubernetes/client-node";

import {
  getKubernetesApplicationClients,
  isKubernetesNotFoundError,
} from "./client";

const EMPTY_PLACEHOLDER = "<none>";
const NEW_LINE = "\n";

// 集群业务时区，跟 logs 视图保持一致。
const DISPLAY_TIMEZONE = "Asia/Shanghai";
const DISPLAY_TZ_OFFSET = "+0800";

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

const HEAD_WIDTH = 18;
const OWNER_WIDTH = 16;
const TAIL_WIDTH = 17;
const IP_ROW_WIDTH = 14;

function row(label: string, value: string, width: number): string {
  return `${label}${" ".repeat(Math.max(1, width - label.length))}${value}`;
}

// @kubernetes/client-node 反序列化部分资源时把时间留作 string，统一转 Date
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
  // Intl 在 hour12: false 下凌晨可能输出 "24" 而非 "00"
  let hour = get("hour");
  if (hour === "24") {
    hour = "00";
  }
  return `${get("weekday")}, ${get("day")} ${get("month")} ${get("year")} ${hour}:${get("minute")}:${get("second")} ${DISPLAY_TZ_OFFSET}`;
}

function joinMap(
  map: Record<string, string> | undefined,
  sep: string
): string[] {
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
    lines.push(`${label}${EMPTY_PLACEHOLDER}`);
    return;
  }
  const padding = " ".repeat(label.length);
  lines.push(`${label}${values[0]}`);
  for (const value of values.slice(1)) {
    lines.push(`${padding}${value}`);
  }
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
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

function indent(lines: string[], depth: number): string[] {
  const padding = " ".repeat(depth);
  return lines.map((line) => `${padding}${line}`);
}

function formatVolumeMount(mount: V1VolumeMount): string {
  const flags: string[] = [mount.readOnly ? "ro" : "rw"];
  if (mount.subPath) {
    flags.push(`path=${JSON.stringify(mount.subPath)}`);
  }
  return `${mount.mountPath} from ${mount.name} (${flags.join(",")})`;
}

function formatEnv(env: V1EnvVar | undefined): string {
  if (!env) {
    return EMPTY_PLACEHOLDER;
  }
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

function formatRunningState(
  running: NonNullable<NonNullable<V1ContainerStatus["state"]>["running"]>
): string[] {
  return [
    "State:          Running",
    `  Started:      ${formatRFC1123Z(running.startedAt)}`,
  ];
}

function formatWaitingState(
  waiting: NonNullable<NonNullable<V1ContainerStatus["state"]>["waiting"]>
): string[] {
  const lines: string[] = ["State:          Waiting"];
  if (waiting.reason) {
    lines.push(`  Reason:       ${waiting.reason}`);
  }
  if (waiting.message) {
    lines.push(`  Message:      ${waiting.message}`);
  }
  return lines;
}

function formatTerminatedState(
  terminated: NonNullable<
    NonNullable<V1ContainerStatus["state"]>["terminated"]
  >,
  label: "State" | "Last State"
): string[] {
  const head =
    label === "State"
      ? "State:          Terminated"
      : "Last State:     Terminated";
  const lines: string[] = [head];
  if (terminated.reason) {
    lines.push(`  Reason:       ${terminated.reason}`);
  }
  lines.push(`  Exit Code:    ${terminated.exitCode ?? "<unknown>"}`);
  if (terminated.startedAt) {
    lines.push(`  Started:      ${formatRFC1123Z(terminated.startedAt)}`);
  }
  if (terminated.finishedAt) {
    lines.push(`  Finished:     ${formatRFC1123Z(terminated.finishedAt)}`);
  }
  return lines;
}

function formatContainerCurrentState(
  state: V1ContainerStatus["state"] | undefined
): string[] {
  if (state?.running) {
    return formatRunningState(state.running);
  }
  if (state?.waiting) {
    return formatWaitingState(state.waiting);
  }
  if (state?.terminated) {
    return formatTerminatedState(state.terminated, "State");
  }
  return ["State:          <unknown>"];
}

function buildContainerHeadRows(
  container: V1Container,
  status: V1ContainerStatus | undefined
): [string, string][] {
  const rows: [string, string][] = [];
  if (status?.containerID) {
    rows.push(["Container ID:", status.containerID]);
  }
  rows.push(["Image:", container.image ?? EMPTY_PLACEHOLDER]);
  if (status?.imageID) {
    rows.push(["Image ID:", status.imageID]);
  }
  if (container.ports?.length) {
    const ports = container.ports
      .map((port) => `${port.containerPort}/${port.protocol ?? "TCP"}`)
      .join(", ");
    const hostPorts = container.ports
      .map((port) => `${port.hostPort ?? 0}/${port.protocol ?? "TCP"}`)
      .join(", ");
    rows.push(["Port:", ports]);
    rows.push(["Host Port:", hostPorts]);
  } else {
    rows.push(["Port:", EMPTY_PLACEHOLDER]);
    rows.push(["Host Port:", EMPTY_PLACEHOLDER]);
  }
  if (container.securityContext?.seccompProfile?.type) {
    rows.push([
      "SeccompProfile:",
      container.securityContext.seccompProfile.type,
    ]);
  }
  return rows;
}

function pushCommandArgs(lines: string[], container: V1Container): void {
  if (container.command?.length) {
    lines.push("Command:");
    for (const cmd of container.command) {
      lines.push(`  ${cmd}`);
    }
  }
  if (container.args?.length) {
    lines.push("Args:");
    for (const arg of container.args) {
      lines.push(`  ${arg}`);
    }
  }
}

function pushResources(lines: string[], container: V1Container): void {
  const limits = container.resources?.limits;
  if (limits && Object.keys(limits).length > 0) {
    lines.push("Limits:");
    const w = Math.max(...Object.keys(limits).map((k) => k.length + 1)) + 2;
    for (const [k, v] of Object.entries(limits)) {
      lines.push(`  ${row(`${k}:`, String(v), w)}`);
    }
  }
  const requests = container.resources?.requests;
  if (requests && Object.keys(requests).length > 0) {
    lines.push("Requests:");
    const w = Math.max(...Object.keys(requests).map((k) => k.length + 1)) + 2;
    for (const [k, v] of Object.entries(requests)) {
      lines.push(`  ${row(`${k}:`, String(v), w)}`);
    }
  }
}

function pushProbes(lines: string[], container: V1Container): void {
  if (container.livenessProbe) {
    lines.push(`Liveness:    ${formatProbe(container.livenessProbe)}`);
  }
  if (container.readinessProbe) {
    lines.push(`Readiness:   ${formatProbe(container.readinessProbe)}`);
  }
  if (container.startupProbe) {
    lines.push(`Startup:     ${formatProbe(container.startupProbe)}`);
  }
}

function formatEnvFromEntry(entry: V1EnvFromSource): string {
  const ref = entry.secretRef ?? entry.configMapRef;
  const name = ref?.name ?? "<unknown>";
  const kind = entry.secretRef ? "Secret" : "ConfigMap";
  const optional = ref?.optional ?? false;
  const source = entry.prefix ? `${kind} with prefix '${entry.prefix}'` : kind;
  return `${name}  ${source}  Optional: ${optional}`;
}

function pushEnvFrom(lines: string[], container: V1Container): void {
  if (!container.envFrom?.length) {
    return;
  }
  lines.push("Environment Variables from:");
  for (const entry of container.envFrom) {
    lines.push(`  ${formatEnvFromEntry(entry)}`);
  }
}

function pushEnvAndMounts(
  lines: string[],
  container: V1Container,
  labelW: number
): void {
  if (container.env?.length) {
    lines.push("Environment:");
    for (const env of container.env) {
      lines.push(`  ${formatEnv(env)}`);
    }
  } else {
    lines.push(row("Environment:", EMPTY_PLACEHOLDER, labelW));
  }
  if (container.volumeMounts?.length) {
    lines.push("Mounts:");
    for (const mount of container.volumeMounts) {
      lines.push(`  ${formatVolumeMount(mount)}`);
    }
  } else {
    lines.push(row("Mounts:", EMPTY_PLACEHOLDER, labelW));
  }
}

// kubectl describe 把容器内部字段分成两组独立对齐：
// - head 组：Container ID / Image / Image ID / Port / Host Port / SeccompProfile
// - tail 组：Ready / Restart Count / Environment / Mounts（与 State 子项同宽 16）
const CONTAINER_TAIL_WIDTH = "Restart Count:".length + 2;

function buildContainerLines(
  container: V1Container,
  status: V1ContainerStatus | undefined
): string[] {
  const headRows = buildContainerHeadRows(container, status);
  const headW = Math.max(...headRows.map(([k]) => k.length)) + 2;
  const lines: string[] = headRows.map(([k, v]) => row(k, v, headW));

  pushCommandArgs(lines, container);
  lines.push(...formatContainerCurrentState(status?.state));
  if (status?.lastState?.terminated) {
    lines.push(
      ...formatTerminatedState(status.lastState.terminated, "Last State")
    );
  }
  lines.push(
    row("Ready:", status?.ready ? "True" : "False", CONTAINER_TAIL_WIDTH)
  );
  lines.push(
    row(
      "Restart Count:",
      String(status?.restartCount ?? 0),
      CONTAINER_TAIL_WIDTH
    )
  );
  pushResources(lines, container);
  pushProbes(lines, container);
  pushEnvFrom(lines, container);
  pushEnvAndMounts(lines, container, CONTAINER_TAIL_WIDTH);
  return lines;
}

function buildContainerSection(
  container: V1Container,
  status: V1ContainerStatus | undefined
): string[] {
  return [
    `${container.name}:`,
    ...indent(buildContainerLines(container, status), 2),
  ];
}

function buildContainersBlock(
  title: string,
  containers: V1Container[] | undefined,
  statusByName: Map<string, V1ContainerStatus>
): string[] | null {
  if (!containers?.length) {
    return null;
  }
  const lines: string[] = [title];
  for (const container of containers) {
    lines.push(
      ...indent(
        buildContainerSection(container, statusByName.get(container.name)),
        2
      )
    );
  }
  return lines;
}

function pushPriority(lines: string[], pod: V1Pod): void {
  const spec = pod.spec;
  if (spec?.priorityClassName) {
    lines.push(
      row(
        "Priority Class:",
        `${spec.priorityClassName} (${spec.priority ?? 0})`,
        HEAD_WIDTH
      )
    );
    return;
  }
  lines.push(row("Priority:", String(spec?.priority ?? 0), HEAD_WIDTH));
}

function pushNodeLine(lines: string[], pod: V1Pod): void {
  const nodeName = pod.spec?.nodeName;
  const hostIP = pod.status?.hostIP;
  let value: string;
  if (nodeName) {
    value = hostIP ? `${nodeName}/${hostIP}` : nodeName;
  } else {
    value = EMPTY_PLACEHOLDER;
  }
  lines.push(row("Node:", value, HEAD_WIDTH));
}

function pushIps(lines: string[], pod: V1Pod): void {
  const status = pod.status;
  if (status?.podIP) {
    lines.push(row("IP:", status.podIP, HEAD_WIDTH));
  }
  if (status?.podIPs?.length) {
    lines.push("IPs:");
    for (const ip of status.podIPs) {
      lines.push(`  ${row("IP:", ip.ip ?? "", IP_ROW_WIDTH)}`);
    }
  }
}

function buildPodHead(pod: V1Pod): string[] {
  const meta = pod.metadata;
  const spec = pod.spec;
  const status = pod.status;
  const lines: string[] = [];

  lines.push(row("Name:", meta?.name ?? EMPTY_PLACEHOLDER, HEAD_WIDTH));
  lines.push(
    row("Namespace:", meta?.namespace ?? EMPTY_PLACEHOLDER, HEAD_WIDTH)
  );
  pushPriority(lines, pod);
  lines.push(
    row("Service Account:", spec?.serviceAccountName ?? "default", HEAD_WIDTH)
  );
  pushNodeLine(lines, pod);
  lines.push(row("Start Time:", formatRFC1123Z(status?.startTime), HEAD_WIDTH));

  pushMultilineField(lines, "Labels:           ", joinMap(meta?.labels, "="));
  pushMultilineField(
    lines,
    "Annotations:      ",
    joinMap(meta?.annotations, ": ")
  );

  lines.push(row("Status:", status?.phase ?? EMPTY_PLACEHOLDER, HEAD_WIDTH));
  pushIps(lines, pod);

  const owner = meta?.ownerReferences?.[0];
  if (owner) {
    lines.push(
      row("Controlled By:", `${owner.kind}/${owner.name}`, OWNER_WIDTH)
    );
  }
  if (meta?.deletionTimestamp) {
    lines.push(
      row(
        "Termination Grace Period:",
        `${spec?.terminationGracePeriodSeconds ?? 30}s`,
        HEAD_WIDTH
      )
    );
  }
  return lines;
}

function buildConditionsBlock(pod: V1Pod): string[] | null {
  const conditions = pod.status?.conditions;
  if (!conditions?.length) {
    return null;
  }
  const longest = conditions.reduce(
    (acc, c) => Math.max(acc, (c.type ?? "").length),
    "Type".length
  );
  const labelW = longest + 3;
  const lines: string[] = ["Conditions:", `  ${"Type".padEnd(labelW)}Status`];
  for (const condition of conditions) {
    lines.push(
      `  ${(condition.type ?? "").padEnd(labelW)}${condition.status ?? ""}`
    );
  }
  return lines;
}

type VolumeDetails = {
  type: string;
  extras: [string, string][];
};

function projectedDetails(volume: V1Volume): VolumeDetails {
  const extras: [string, string][] = [];
  for (const src of volume.projected?.sources ?? []) {
    if (src.serviceAccountToken?.expirationSeconds !== undefined) {
      extras.push([
        "TokenExpirationSeconds:",
        String(src.serviceAccountToken.expirationSeconds),
      ]);
    }
    if (src.configMap?.name) {
      extras.push(["ConfigMapName:", src.configMap.name]);
      extras.push(["Optional:", String(src.configMap.optional ?? false)]);
    }
    if (src.downwardAPI) {
      extras.push(["DownwardAPI:", "true"]);
    }
  }
  return {
    extras,
    type: "Projected (a volume that contains injected data from multiple sources)",
  };
}

function emptyDirDetails(volume: V1Volume): VolumeDetails {
  return {
    extras: [
      ["Medium:", volume.emptyDir?.medium ?? ""],
      [
        "SizeLimit:",
        volume.emptyDir?.sizeLimit
          ? String(volume.emptyDir.sizeLimit)
          : "<unset>",
      ],
    ],
    type: "EmptyDir (a temporary directory that shares a pod's lifetime)",
  };
}

function formatVolumeDetails(volume: V1Volume): VolumeDetails {
  if (volume.projected) {
    return projectedDetails(volume);
  }
  if (volume.emptyDir) {
    return emptyDirDetails(volume);
  }
  if (volume.configMap) {
    return {
      extras: [
        ["Name:", volume.configMap.name ?? ""],
        ["Optional:", String(volume.configMap.optional ?? false)],
      ],
      type: "ConfigMap (a volume populated by a ConfigMap)",
    };
  }
  if (volume.secret) {
    return {
      extras: [
        ["SecretName:", volume.secret.secretName ?? ""],
        ["Optional:", String(volume.secret.optional ?? false)],
      ],
      type: "Secret (a volume populated by a Secret)",
    };
  }
  if (volume.persistentVolumeClaim) {
    return {
      extras: [
        ["ClaimName:", volume.persistentVolumeClaim.claimName],
        ["ReadOnly:", String(volume.persistentVolumeClaim.readOnly ?? false)],
      ],
      type: "PersistentVolumeClaim (a reference to a PersistentVolumeClaim in the same namespace)",
    };
  }
  if (volume.hostPath) {
    return {
      extras: [
        ["Path:", volume.hostPath.path],
        ["HostPathType:", volume.hostPath.type ?? ""],
      ],
      type: "HostPath (bare host directory volume)",
    };
  }
  if (volume.downwardAPI) {
    return {
      extras: [],
      type: "DownwardAPI (a volume populated by information about the pod)",
    };
  }
  return { extras: [], type: "<unknown>" };
}

function buildVolumesBlock(pod: V1Pod): string[] | null {
  const volumes = pod.spec?.volumes;
  if (!volumes?.length) {
    return null;
  }
  const lines: string[] = ["Volumes:"];
  for (const volume of volumes) {
    lines.push(`  ${volume.name}:`);
    const { type, extras } = formatVolumeDetails(volume);
    const allRows: [string, string][] = [["Type:", type], ...extras];
    // kubectl tabwriter 默认 padding=3，每个 volume 子段独立按本段最长 label 对齐
    const labelW = Math.max(...allRows.map(([k]) => k.length)) + 3;
    for (const [k, v] of allRows) {
      lines.push(`    ${row(k, v, labelW)}`);
    }
  }
  return lines;
}

function formatToleration(toleration: V1Toleration): string {
  let s = toleration.key ?? "";
  if (toleration.value) {
    s += `=${toleration.value}`;
  }
  if (toleration.effect) {
    s += `:${toleration.effect}`;
  }
  if (toleration.operator) {
    s += ` op=${toleration.operator}`;
  }
  if (
    toleration.tolerationSeconds !== undefined &&
    toleration.tolerationSeconds !== null
  ) {
    s += ` for ${toleration.tolerationSeconds}s`;
  }
  return s || EMPTY_PLACEHOLDER;
}

function buildPodTail(pod: V1Pod): string[] {
  const spec = pod.spec;
  const status = pod.status;
  const tail: string[] = [];
  tail.push(
    row("QoS Class:", status?.qosClass ?? EMPTY_PLACEHOLDER, TAIL_WIDTH)
  );
  const nodeSelector = joinMap(spec?.nodeSelector, "=");
  tail.push(
    nodeSelector.length === 0
      ? row("Node-Selectors:", EMPTY_PLACEHOLDER, TAIL_WIDTH)
      : row("Node-Selectors:", nodeSelector.join(", "), TAIL_WIDTH)
  );
  if (spec?.tolerations?.length) {
    const formatted = spec.tolerations.map(formatToleration);
    pushMultilineField(tail, "Tolerations:     ", formatted);
  } else {
    tail.push(row("Tolerations:", EMPTY_PLACEHOLDER, TAIL_WIDTH));
  }
  return tail;
}

function buildEventLine(event: CoreV1Event): string {
  const lastTs = event.lastTimestamp ?? event.eventTime ?? event.firstTimestamp;
  const age = formatDuration(lastTs ?? undefined);
  const type = event.type ?? "Normal";
  const reason = event.reason ?? "";
  const message = event.message ?? "";
  const from = event.source?.component
    ? `${event.source.component}${
        event.source.host ? `, ${event.source.host}` : ""
      }`
    : (event.reportingComponent ?? "");
  return `  ${type.padEnd(8)}  ${reason.padEnd(20)}  ${age.padEnd(8)}  ${from.padEnd(20)}  ${message}`;
}

function buildEventsBlock(events: CoreV1Event[]): string[] {
  if (events.length === 0) {
    return [row("Events:", EMPTY_PLACEHOLDER, TAIL_WIDTH)];
  }
  const lines: string[] = [
    "Events:",
    "  Type      Reason                Age       From                  Message",
    "  --------  --------------------  --------  --------------------  -------",
  ];
  for (const event of events) {
    lines.push(buildEventLine(event));
  }
  return lines;
}

function indexContainerStatuses(pod: V1Pod): Map<string, V1ContainerStatus> {
  const map = new Map<string, V1ContainerStatus>();
  for (const st of pod.status?.initContainerStatuses ?? []) {
    map.set(st.name, st);
  }
  for (const st of pod.status?.containerStatuses ?? []) {
    map.set(st.name, st);
  }
  return map;
}

export function formatPodDescribeText(
  pod: V1Pod,
  events: CoreV1Event[]
): string {
  const statusByName = indexContainerStatuses(pod);
  const sections: (string[] | null)[] = [
    buildPodHead(pod),
    buildContainersBlock(
      "Init Containers:",
      pod.spec?.initContainers,
      statusByName
    ),
    buildContainersBlock("Containers:", pod.spec?.containers, statusByName),
    buildConditionsBlock(pod),
    buildVolumesBlock(pod),
    // Pod tail 与 Events 在 kubectl 中不分段，合并为单段输出
    [...buildPodTail(pod), ...buildEventsBlock(events)],
  ];
  // kubectl describe 段与段之间用单换行，不加空行
  return sections
    .filter((section): section is string[] => Boolean(section))
    .map((lines) => lines.join(NEW_LINE))
    .join(NEW_LINE);
}

export type ListPodEventsInput = {
  namespace: string;
  podUid: string;
};

export async function listPodEvents({
  namespace,
  podUid,
}: ListPodEventsInput): Promise<CoreV1Event[]> {
  const { core } = getKubernetesApplicationClients();
  try {
    const response = await core.listNamespacedEvent({
      fieldSelector: `involvedObject.uid=${podUid}`,
      namespace,
    });
    const items = [...response.items];
    const eventTimestamp = (event: CoreV1Event): number =>
      toDate(
        event.lastTimestamp ?? event.eventTime ?? event.firstTimestamp
      )?.getTime() ?? 0;
    items.sort((left, right) => eventTimestamp(right) - eventTimestamp(left));
    return items;
  } catch (error) {
    if (isKubernetesNotFoundError(error)) {
      return [];
    }
    throw error;
  }
}

export type ReadPodDescribeInput = {
  namespace: string;
  podName: string;
};

export type ReadPodDescribeResult = {
  pod: V1Pod;
  events: CoreV1Event[];
  text: string;
};

export async function readPodDescribe({
  namespace,
  podName,
}: ReadPodDescribeInput): Promise<ReadPodDescribeResult | null> {
  const { core } = getKubernetesApplicationClients();
  try {
    const pod = await core.readNamespacedPod({ name: podName, namespace });
    const podUid = pod.metadata?.uid;
    const events = podUid ? await listPodEvents({ namespace, podUid }) : [];
    return {
      events,
      pod,
      text: formatPodDescribeText(pod, events),
    };
  } catch (error) {
    if (isKubernetesNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}
