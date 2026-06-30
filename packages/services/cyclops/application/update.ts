import { createConfigAuditLog } from "../config-audit";
import { ConfigAuditOperation, db } from "../db";
import {
  parseApplicationConfig,
  toApplicationConfig,
  toApplicationJsonInput,
} from "./config";
import {
  ApplicationIdImmutableError,
  ApplicationNotFoundError,
} from "./errors";
import type { ApplicationConfig, ApplicationConfigOperator } from "./types";

export async function updateApplication(
  id: string,
  input: ApplicationConfig,
  operator: ApplicationConfigOperator
): Promise<ApplicationConfig> {
  const application = parseApplicationConfig(input);
  if (application.id !== id) {
    throw new ApplicationIdImmutableError();
  }

  const existing = await db.application.findUnique({
    select: { id: true },
    where: { id },
  });
  if (!existing) {
    throw new ApplicationNotFoundError();
  }

  const row = await db.$transaction(async (tx) => {
    const updated = await tx.application.update({
      data: {
        name: application.name,
        namespace: application.namespace,
        playbook: toApplicationJsonInput(application.playbook),
        services: toApplicationJsonInput(application.services),
      },
      where: { id },
    });
    await createConfigAuditLog(
      {
        operation: ConfigAuditOperation.UPDATE,
        operator,
        resourceId: id,
        resourceType: "application",
      },
      tx
    );
    return updated;
  });

  return toApplicationConfig(row);
}
