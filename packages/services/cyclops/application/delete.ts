import { createConfigAuditLog } from "../config-audit";
import { ConfigAuditOperation, db, TaskStatus, TaskType } from "../db";
import {
  ApplicationDeleteBlockedError,
  ApplicationNotFoundError,
} from "./errors";
import type { ApplicationConfigOperator } from "./types";

const ACTIVE_DEPLOY_STATUSES = [TaskStatus.PENDING, TaskStatus.RUNNING];

export async function deleteApplication(
  id: string,
  operator: ApplicationConfigOperator
): Promise<void> {
  const existing = await db.application.findUnique({
    select: { id: true },
    where: { id },
  });
  if (!existing) {
    throw new ApplicationNotFoundError();
  }

  const activeTask = await db.task.findFirst({
    select: { id: true },
    where: {
      parameters: { path: ["applicationId"], equals: id },
      status: { in: ACTIVE_DEPLOY_STATUSES },
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });
  if (activeTask) {
    throw new ApplicationDeleteBlockedError();
  }

  await db.$transaction(async (tx) => {
    await tx.applicationHook.deleteMany({ where: { applicationId: id } });
    await tx.application.delete({ where: { id } });
    await createConfigAuditLog(
      {
        operation: ConfigAuditOperation.DELETE,
        operator,
        resourceId: id,
        resourceType: "application",
      },
      tx
    );
  });
}
