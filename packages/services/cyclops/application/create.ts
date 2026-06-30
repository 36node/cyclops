import { createConfigAuditLog } from "../config-audit";
import { ConfigAuditOperation, db } from "../db";
import {
  parseApplicationConfig,
  toApplicationConfig,
  toApplicationJsonInput,
} from "./config";
import { ApplicationIdExistsError } from "./errors";
import type { ApplicationConfig, ApplicationConfigOperator } from "./types";

export async function createApplication(
  input: ApplicationConfig,
  operator: ApplicationConfigOperator
): Promise<ApplicationConfig> {
  const application = parseApplicationConfig(input);
  const existing = await db.application.findUnique({
    select: { id: true },
    where: { id: application.id },
  });
  if (existing) {
    throw new ApplicationIdExistsError(application.id);
  }

  const row = await db.$transaction(async (tx) => {
    const created = await tx.application.create({
      data: {
        id: application.id,
        name: application.name,
        namespace: application.namespace,
        playbook: toApplicationJsonInput(application.playbook),
        services: toApplicationJsonInput(application.services),
      },
    });
    await createConfigAuditLog(
      {
        operation: ConfigAuditOperation.CREATE,
        operator,
        resourceId: application.id,
        resourceType: "application",
      },
      tx
    );
    return created;
  });

  return toApplicationConfig(row);
}
