import {
  getApplicationServiceStatus,
  readPodDescribe,
  resolveInstanceLogAppName,
} from "@repo/kubernetes";
import {
  type HostnameLocation,
  type LogEntry,
  type LogQueryMode,
  listDetectedLabels,
  listLabels,
  queryRange,
  tailLogs,
} from "@repo/loki";

import { getApplicationConfig } from "./config";

const HOSTNAME_PROBE_TTL_MS = 5 * 60 * 1000;
const HOSTNAME_PROBE_FAILURE_TTL_MS = 30 * 1000;
const DEFAULT_LOG_LIMIT = 1000;
const DEFAULT_POLL_BATCH_SIZE = 50;
const DEFAULT_LOG_WINDOW_MS = 24 * 60 * 60 * 1000;

const NS_PER_MS = 1_000_000n;

let hostnameProbeCache: {
  result: HostnameLocation;
  expiresAt: number;
} | null = null;

export function applicationLogNowNs(): string {
  return (BigInt(Date.now()) * NS_PER_MS).toString();
}

export function applicationLogNsBefore(ms: number): string {
  return (BigInt(Date.now() - ms) * NS_PER_MS).toString();
}

function cacheHostname(
  result: HostnameLocation,
  ttlMs = HOSTNAME_PROBE_TTL_MS
): HostnameLocation {
  hostnameProbeCache = {
    expiresAt: Date.now() + ttlMs,
    result,
  };
  return result;
}

async function detectHostnameLabel(
  namespace: string
): Promise<HostnameLocation> {
  if (hostnameProbeCache && Date.now() < hostnameProbeCache.expiresAt) {
    return hostnameProbeCache.result;
  }

  try {
    const streamLabels = await listLabels();
    if (streamLabels.includes("hostname")) {
      return cacheHostname("stream-label");
    }
  } catch {
    return cacheHostname("missing", HOSTNAME_PROBE_FAILURE_TTL_MS);
  }

  try {
    const detected = await listDetectedLabels({
      endNs: applicationLogNowNs(),
      query: `{namespace=${JSON.stringify(namespace)}}`,
      startNs: applicationLogNsBefore(5 * 60 * 1000),
    });
    if (detected.some((entry) => entry.label === "hostname")) {
      return cacheHostname("metadata");
    }
  } catch {
    // Older Loki deployments may not support detected_labels.
  }

  return cacheHostname("missing");
}

function modeFromLocation(location: HostnameLocation): LogQueryMode {
  if (location === "stream-label") {
    return "pod-stream";
  }
  if (location === "metadata") {
    return "pod-metadata";
  }
  return "service";
}

export function buildApplicationInstanceLogQuery(input: {
  location: HostnameLocation;
  namespace: string;
  podName: string;
  appName: string;
}): string {
  const { location, namespace, podName, appName } = input;
  if (location === "stream-label") {
    return `{namespace=${JSON.stringify(namespace)}, hostname=${JSON.stringify(
      podName
    )}}`;
  }
  if (location === "metadata") {
    return `{namespace=${JSON.stringify(namespace)}} | hostname=${JSON.stringify(
      podName
    )}`;
  }
  return `{namespace=${JSON.stringify(namespace)}, app=${JSON.stringify(
    appName
  )}}`;
}

export function compareApplicationLogNsString(
  left: string,
  right: string
): number {
  if (left.length !== right.length) {
    return left.length - right.length;
  }
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function nsBeforeTimestamp(tsNs: string): string | null {
  const value = BigInt(tsNs);
  if (value <= 0n) {
    return null;
  }
  return (value - 1n).toString();
}

async function queryRangeInBatches(input: {
  query: string;
  startNs: string;
  endNs: string;
  limit: number;
}): Promise<LogEntry[]> {
  const entries: LogEntry[] = [];
  let cursorEndNs: string | null = input.endNs;

  while (cursorEndNs && entries.length < input.limit) {
    if (compareApplicationLogNsString(cursorEndNs, input.startNs) < 0) {
      break;
    }

    const remaining = input.limit - entries.length;
    const batchLimit = Math.min(remaining, DEFAULT_POLL_BATCH_SIZE);
    const batch = await queryRange({
      direction: "backward",
      endNs: cursorEndNs,
      limit: batchLimit,
      query: input.query,
      startNs: input.startNs,
    });

    if (batch.length === 0) {
      break;
    }

    entries.unshift(...batch);

    if (batch.length < batchLimit) {
      break;
    }

    const oldestNs = batch.at(0)?.tsNs;
    if (!oldestNs) {
      break;
    }

    cursorEndNs = nsBeforeTimestamp(oldestNs);
  }

  return entries.slice(-input.limit);
}

export type ApplicationInstanceRef = {
  appId: string;
  serviceName: string;
  instanceName: string;
};

export type ResolvedApplicationInstance = {
  namespace: string;
  podName: string;
  serviceName: string;
};

export class ApplicationInstanceNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApplicationInstanceNotFoundError";
  }
}

function isApplicationInstanceNotFoundError(
  error: unknown
): error is ApplicationInstanceNotFoundError {
  return error instanceof ApplicationInstanceNotFoundError;
}

export async function resolveApplicationInstance(
  input: ApplicationInstanceRef
): Promise<ResolvedApplicationInstance> {
  const config = await getApplicationConfig(input.appId);
  if (!config) {
    throw new ApplicationInstanceNotFoundError(
      `Application not found: ${input.appId}`
    );
  }
  const serviceConfig = config.services.find(
    (item) => item.name === input.serviceName
  );
  if (!serviceConfig) {
    throw new ApplicationInstanceNotFoundError(
      `Service not found: ${input.serviceName}`
    );
  }
  const serviceStatus = await getApplicationServiceStatus({
    namespace: config.namespace,
    service: serviceConfig,
  });
  const pod = serviceStatus?.pods.find((p) => p.name === input.instanceName);
  if (!pod) {
    throw new ApplicationInstanceNotFoundError(
      `Instance not found: ${input.instanceName}`
    );
  }
  return {
    namespace: config.namespace,
    podName: input.instanceName,
    serviceName: input.serviceName,
  };
}

export type ApplicationInstanceDescribe = {
  text: string;
};

export async function getApplicationInstanceDescribe(
  input: ApplicationInstanceRef
): Promise<ApplicationInstanceDescribe | null> {
  try {
    const { namespace, podName } = await resolveApplicationInstance(input);
    const result = await readPodDescribe({ namespace, podName });
    if (!result) {
      return null;
    }
    return { text: result.text };
  } catch (error) {
    if (isApplicationInstanceNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export type GetApplicationInstanceLogsInput = ApplicationInstanceRef & {
  startNs?: string;
  endNs?: string;
  limit?: number;
};

export type ApplicationInstanceLogs = {
  entries: LogEntry[];
  mode: LogQueryMode;
  lastNs: string | null;
};

export function queryApplicationLogsInBatches(input: {
  query: string;
  startNs: string;
  endNs: string;
  limit: number;
}): Promise<LogEntry[]> {
  return queryRangeInBatches(input);
}

export async function getApplicationInstanceLogs(
  input: GetApplicationInstanceLogsInput
): Promise<ApplicationInstanceLogs | null> {
  try {
    const { namespace, podName, serviceName } =
      await resolveApplicationInstance(input);
    const location = await detectHostnameLabel(namespace);
    const appName = await resolveInstanceLogAppName({ namespace, podName });
    const query = buildApplicationInstanceLogQuery({
      location,
      namespace,
      podName,
      appName: appName ?? serviceName,
    });
    const endNs = input.endNs ?? applicationLogNowNs();
    const startNs =
      input.startNs ?? applicationLogNsBefore(DEFAULT_LOG_WINDOW_MS);
    const entries = await queryRangeInBatches({
      endNs,
      limit: input.limit ?? DEFAULT_LOG_LIMIT,
      query,
      startNs,
    });
    return {
      entries,
      lastNs: entries.at(-1)?.tsNs ?? null,
      mode: modeFromLocation(location),
    };
  } catch (error) {
    if (isApplicationInstanceNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function streamApplicationInstanceLogs(input: {
  appId: string;
  serviceName: string;
  instanceName: string;
  startNs?: string;
  signal?: AbortSignal;
}): Promise<AsyncGenerator<LogEntry> | null> {
  try {
    const { namespace, podName, serviceName } =
      await resolveApplicationInstance(input);
    const location = await detectHostnameLabel(namespace);
    const appName = await resolveInstanceLogAppName({ namespace, podName });
    const query = buildApplicationInstanceLogQuery({
      location,
      namespace,
      podName,
      appName: appName ?? serviceName,
    });
    return tailLogs({ query, signal: input.signal, startNs: input.startNs });
  } catch (error) {
    if (isApplicationInstanceNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}
