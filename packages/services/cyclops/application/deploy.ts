import { createTask } from "../../task";
import { db, type Task, TaskStatus, TaskType } from "../db";
import { getApplicationConfig, getCyclopsConfig } from "./config";
import type { ApplicationDeployTaskSummary } from "./types";

export type DeployApplicationInput = {
  site: string;
};

type DeployTaskCandidate = Pick<Task, "id" | "status" | "updatedAt">;

const ACTIVE_DEPLOY_STATUSES = [TaskStatus.PENDING, TaskStatus.RUNNING];

function toDeployTaskSummary(
  task: Pick<Task, "id" | "status" | "updatedAt">
): ApplicationDeployTaskSummary {
  return {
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

export async function getLatestApplicationDeployTask(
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

async function assertNoActiveApplicationDeployTask(site: string) {
  const activeTask = await findApplicationDeployTask(
    site,
    ACTIVE_DEPLOY_STATUSES
  );
  if (activeTask) {
    throw new Error("应用正在部署中，请稍候");
  }
}

async function createApplicationDeployTask({
  site,
}: DeployApplicationInput): Promise<Task> {
  const [application, config] = await Promise.all([
    getApplicationConfig(site),
    getCyclopsConfig(),
  ]);

  if (!application) {
    throw new Error("应用不存在");
  }

  await assertNoActiveApplicationDeployTask(site);

  return createTask({
    jobId: "",
    parameters: {
      action: "deploy",
      extraVarsJson: JSON.stringify(application.playbook.extraVars ?? {}),
      image: application.playbook.image,
      inventory: config.inventory,
      playbookPath: `playbooks/sites/${application.site}/deploy.yaml`,
      site: application.site,
      tag: application.playbook.tag,
    },
    type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
  });
}

export function deployApplication(
  input: DeployApplicationInput
): Promise<Task> {
  return createApplicationDeployTask(input);
}

export function redeployApplication(
  input: DeployApplicationInput
): Promise<Task> {
  return createApplicationDeployTask(input);
}
