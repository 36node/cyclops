import { db } from "@repo/db";

import type { CreateConfigAuditLogInput } from "./types";

type ConfigAuditLogClient = Pick<typeof db, "configAuditLog">;

export async function createConfigAuditLog(
  input: CreateConfigAuditLogInput,
  client: ConfigAuditLogClient = db
): Promise<void> {
  await client.configAuditLog.create({
    data: {
      operation: input.operation,
      operatorId: input.operator.id,
      operatorName: input.operator.name,
      resourceId: input.resourceId,
      resourceType: input.resourceType,
    },
  });
}
