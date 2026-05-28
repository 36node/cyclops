import { namespaceExists } from "../../kubernetes";
import { createTask } from "../../task";
import { db, type Task, TaskStatus, TaskType } from "../db";
import { getApplicationConfig, getCyclopsConfig } from "./config";
import {
  ApplicationDeployInProgressError,
  ApplicationNotFoundError,
  ApplicationNotInstalledError,
} from "./errors";
import type {
  ApplicationDeployTaskSummary,
  ApplicationPlaybookAction,
  ApplicationVariableOverrides,
} from "./types";
import { resolveApplicationDeployExtraVars } from "./variables";

export type DeployApplicationInput = {
  overrides?: ApplicationVariableOverrides;
  site: string;
  variableMode?: "inherit" | "reset";
};

export type UninstallApplicationInput = {
  site: string;
};

type DeployTaskCandidate = Pick<
  Task,
  "id" | "parameters" | "status" | "updatedAt"
>;

type LatestAnyDeployTaskCandidate = Pick<
  Task,
  "id" | "jobId" | "parameters" | "status" | "updatedAt"
>;

const ACTIVE_DEPLOY_STATUSES = [TaskStatus.PENDING, TaskStatus.RUNNING];

function toDeployTaskSummary(
  task: Pick<Task, "id" | "parameters" | "status" | "updatedAt">
): ApplicationDeployTaskSummary {
  const parameters = (task.parameters ?? {}) as Record<string, unknown>;
  const action: ApplicationPlaybookAction =
    parameters.action === "uninstall" ? "uninstall" : "deploy";

  return {
    action,
    id: task.id,
    status: task.status,
    updatedAt: task.updatedAt.toISOString(),
  };
}

function findApplicationDeployTask(
  site: string,
  statuses?: TaskStatus[]
): Promise<DeployTaskCandidate | null> {
  return db.task.findFirst({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      parameters: true,
      status: true,
      updatedAt: true,
    },
    where: {
      parameters: { path: ["site"], equals: site },
      ...(statuses ? { status: { in: statuses } } : {}),
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });
}

export async function getCurrentApplicationDeployTask(
  site: string
): Promise<ApplicationDeployTaskSummary | undefined> {
  const activeTask = await findApplicationDeployTask(
    site,
    ACTIVE_DEPLOY_STATUSES
  );
  if (activeTask) {
    return toDeployTaskSummary(activeTask);
  }

  const latestTask = await findApplicationDeployTask(site);
  if (latestTask?.status === TaskStatus.ERROR) {
    return toDeployTaskSummary(latestTask);
  }

  return;
}

export async function getLatestApplicationDeployTask(
  site: string
): Promise<LatestAnyDeployTaskCandidate | null> {
  const task = await db.task.findFirst({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      jobId: true,
      parameters: true,
      status: true,
      updatedAt: true,
    },
    where: {
      NOT: { parameters: { equals: "uninstall", path: ["action"] } },
      parameters: { equals: site, path: ["site"] },
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });
  return task ?? null;
}

async function assertNoActivePlaybookTask(site: string) {
  const activeTask = await findApplicationDeployTask(
    site,
    ACTIVE_DEPLOY_STATUSES
  );
  if (activeTask) {
    throw new ApplicationDeployInProgressError();
  }
}

async function createApplicationPlaybookTask(
  { overrides, site, variableMode }: DeployApplicationInput,
  action: ApplicationPlaybookAction
): Promise<Task> {
  const [application, config] = await Promise.all([
    getApplicationConfig(site),
    getCyclopsConfig(),
  ]);

  if (!application) {
    throw new ApplicationNotFoundError();
  }

  await assertNoActivePlaybookTask(site);

  if (action === "uninstall") {
    const exists = await namespaceExists(application.namespace);
    if (!exists) {
      throw new ApplicationNotInstalledError();
    }
  }

  const extraVars = await resolveApplicationDeployExtraVars({
    mode: action === "uninstall" ? "inherit" : variableMode,
    overrides: action === "uninstall" ? undefined : overrides,
    site,
  });

  return createTask({
    jobId: "",
    parameters: {
      action,
      extraVarsJson: JSON.stringify(extraVars),
      image: application.playbook.image,
      inventory: config.inventory,
      playbookPath: `playbooks/sites/${application.site}/${action}.yaml`,
      site: application.site,
      tag: application.playbook.tag,
    },
    type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
  });
}

export function deployApplication(
  input: DeployApplicationInput
): Promise<Task> {
  return createApplicationPlaybookTask(input, "deploy");
}

export function redeployApplication(
  input: DeployApplicationInput
): Promise<Task> {
  return createApplicationPlaybookTask(input, "deploy");
}

export function uninstallApplication(
  input: UninstallApplicationInput
): Promise<Task> {
  return createApplicationPlaybookTask(input, "uninstall");
}
