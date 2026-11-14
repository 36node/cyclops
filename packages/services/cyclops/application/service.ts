import type { KubernetesApplicationService } from "@repo/kubernetes";
import {
  getApplicationServiceStatus,
  readServiceDescribe,
  resolveInstanceLogAppName,
} from "@repo/kubernetes";
import { type LogEntry, type LogQueryMode, tailLogs } from "@repo/loki";

import { getApplicationConfig } from "./config";
import {
  applicationLogNowNs,
  applicationLogNsBefore,
  queryApplicationLogsInBatches,
} from "./instance";
import type { ApplicationServiceConfig } from "./types";

const DEFAULT_LOG_LIMIT = 1000;
const DEFAULT_LOG_WINDOW_MS = 24 * 60 * 60 * 1000;
export type ApplicationServiceRef = {
  appId: string;
  serviceName: string;
};

export type ResolvedApplicationService = {
  namespace: string;
  service: ApplicationServiceConfig;
  status: KubernetesApplicationService | null;
};

export class ApplicationServiceNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApplicationServiceNotFoundError";
  }
}

function isApplicationServiceNotFoundError(
  error: unknown
): error is ApplicationServiceNotFoundError {
  return error instanceof ApplicationServiceNotFoundError;
}

export async function resolveApplicationService(
  input: ApplicationServiceRef
): Promise<ResolvedApplicationService> {
  const config = await getApplicationConfig(input.appId);
  if (!config) {
    throw new ApplicationServiceNotFoundError(
      `Application not found: ${input.appId}`
    );
  }
  const service = config.services.find(
    (item) => item.name === input.serviceName
  );
  if (!service) {
    throw new ApplicationServiceNotFoundError(
      `Service not found: ${input.serviceName}`
    );
  }
  const status = await getApplicationServiceStatus({
    namespace: config.namespace,
    service,
  });
  return { namespace: config.namespace, service, status };
}

export type ApplicationServiceDescribe = {
  text: string;
};

export async function getApplicationServiceDescribe(
  input: ApplicationServiceRef
): Promise<ApplicationServiceDescribe | null> {
  try {
    const { namespace, service } = await resolveApplicationService(input);
    return readServiceDescribe({ namespace, service });
  } catch (error) {
    if (isApplicationServiceNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export type GetApplicationServiceLogsInput = ApplicationServiceRef & {
  startNs?: string;
  endNs?: string;
  limit?: number;
};

export type ApplicationServiceLogs = {
  entries: LogEntry[];
  mode: LogQueryMode;
  lastNs: string | null;
};

function buildApplicationServiceLogQuery(input: {
  appName: string;
  namespace: string;
}): string {
  return `{namespace=${JSON.stringify(input.namespace)}, app=${JSON.stringify(
    input.appName
  )}}`;
}

async function resolveServiceLogAppName(
  resolved: ResolvedApplicationService
): Promise<string> {
  const podName = resolved.status?.pods[0]?.name;
  if (!podName) {
    return resolved.service.name;
  }
  return (
    (await resolveInstanceLogAppName({
      namespace: resolved.namespace,
      podName,
    })) ?? resolved.service.name
  );
}

export async function getApplicationServiceLogs(
  input: GetApplicationServiceLogsInput
): Promise<ApplicationServiceLogs | null> {
  try {
    const resolved = await resolveApplicationService(input);
    const appName = await resolveServiceLogAppName(resolved);
    const query = buildApplicationServiceLogQuery({
      appName,
      namespace: resolved.namespace,
    });
    const endNs = input.endNs ?? applicationLogNowNs();
    const startNs =
      input.startNs ?? applicationLogNsBefore(DEFAULT_LOG_WINDOW_MS);
    const entries = await queryApplicationLogsInBatches({
      endNs,
      limit: input.limit ?? DEFAULT_LOG_LIMIT,
      query,
      startNs,
    });
    return {
      entries,
      lastNs: entries.at(-1)?.tsNs ?? null,
      mode: "service",
    };
  } catch (error) {
    if (isApplicationServiceNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function streamApplicationServiceLogs(input: {
  appId: string;
  serviceName: string;
  startNs?: string;
  signal?: AbortSignal;
}): Promise<AsyncGenerator<LogEntry> | null> {
  try {
    const resolved = await resolveApplicationService(input);
    const appName = await resolveServiceLogAppName(resolved);
    const query = buildApplicationServiceLogQuery({
      appName,
      namespace: resolved.namespace,
    });
    return tailLogs({ query, signal: input.signal, startNs: input.startNs });
  } catch (error) {
    if (isApplicationServiceNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}
