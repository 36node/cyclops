import { namespaceExists } from "@repo/kubernetes";

import { createTask } from "../../task";
import { db, type Task, TaskStatus, TaskType } from "../db";
import { getApplicationConfig } from "./config";
import {
  ApplicationDeployInProgressError,
  ApplicationNotFoundError,
  ApplicationNotInstalledError,
} from "./errors";
import type {
  ApplicationDeployTaskSummary,
  ApplicationOperationLogTasks,
  ApplicationPlaybookAction,
  ApplicationVariableOverrides,
} from "./types";
import { resolveApplicationDeployExtraVars } from "./variables";

export type DeployApplicationInput = {
  appId: string;
  overrides?: ApplicationVariableOverrides;
  variableMode?: "inherit" | "reset";
};

export type UninstallApplicationInput = {
  appId: string;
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
const PLAYBOOK_ACTIONS: ApplicationPlaybookAction[] = ["deploy", "uninstall"];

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
  appId: string,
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
      parameters: { path: ["applicationId"], equals: appId },
      ...(statuses ? { status: { in: statuses } } : {}),
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });
}

export async function getCurrentApplicationDeployTask(
  appId: string
): Promise<ApplicationDeployTaskSummary | undefined> {
  const activeTask = await findApplicationDeployTask(
    appId,
    ACTIVE_DEPLOY_STATUSES
  );
  if (activeTask) {
    return toDeployTaskSummary(activeTask);
  }

  const latestTask = await findApplicationDeployTask(appId);
  if (latestTask?.status === TaskStatus.ERROR) {
    return toDeployTaskSummary(latestTask);
  }

  return;
}

export async function getLatestApplicationDeployTask(
  appId: string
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
      parameters: { equals: appId, path: ["applicationId"] },
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });
  return task ?? null;
}

export async function getLatestApplicationOperationLogTasks(
  appId: string
): Promise<ApplicationOperationLogTasks> {
  const entries = await Promise.all(
    PLAYBOOK_ACTIONS.map(async (action) => {
      const task = await db.task.findFirst({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          parameters: true,
          status: true,
          updatedAt: true,
        },
        where: {
          AND: [
            { parameters: { path: ["applicationId"], equals: appId } },
            action === "uninstall"
              ? { parameters: { path: ["action"], equals: "uninstall" } }
              : {
                  NOT: {
                    parameters: { equals: "uninstall", path: ["action"] },
                  },
                },
          ],
          type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
        },
      });

      return [action, task ? toDeployTaskSummary(task) : null] as const;
    })
  );

  return Object.fromEntries(entries) as ApplicationOperationLogTasks;
}

async function assertNoActivePlaybookTask(appId: string) {
  const activeTask = await findApplicationDeployTask(
    appId,
    ACTIVE_DEPLOY_STATUSES
  );
  if (activeTask) {
    throw new ApplicationDeployInProgressError();
  }
}

async function createApplicationPlaybookTask(
  { appId, overrides, variableMode }: DeployApplicationInput,
  action: ApplicationPlaybookAction
): Promise<Task> {
  const application = await getApplicationConfig(appId);

  if (!application) {
    throw new ApplicationNotFoundError();
  }

  await assertNoActivePlaybookTask(appId);

  if (action === "uninstall") {
    const exists = await namespaceExists(application.namespace);
    if (!exists) {
      throw new ApplicationNotInstalledError();
    }
  }

  const extraVars = await resolveApplicationDeployExtraVars({
    appId,
    mode: action === "uninstall" ? "inherit" : variableMode,
    overrides: action === "uninstall" ? undefined : overrides,
  });

  return createTask({
    jobId: "",
    parameters: {
      action,
      applicationId: application.id,
      ...(application.playbook.externalHelmChart && {
        externalHelmChartRegistry:
          application.playbook.externalHelmChart.registry,
      }),
      extraVarsJson: JSON.stringify(extraVars),
      image: application.playbook.image,
      inventory: application.playbook.inventory,
      playbookPath: `playbooks/sites/${application.playbook.site}/${action}.yaml`,
      site: application.playbook.site,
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
