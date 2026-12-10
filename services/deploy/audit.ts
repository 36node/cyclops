import { ConfigAuditOperation, db } from "@repo/db";

export type AuditResource =
  | "environment"
  | "environment-credential"
  | "environment-key"
  | "app-token"
  | "deployment"
  | "deployment-service"
  | "deployment-variables"
  | "deployment-secrets"
  | "namespace"
  | "namespace-pattern"
  | "namespace-registry"
  | "namespace-secrets"
  | "app-cleanup"
  | "registry-credential"
  | "app"
  | "app-values"
  | "app-repository"
  | "user-token";

const OPERATIONS = {
  create: ConfigAuditOperation.CREATE,
  update: ConfigAuditOperation.UPDATE,
  delete: ConfigAuditOperation.DELETE,
} as const;

/** 写一条审计记录。审计失败不影响操作本身，只打日志。 */
export async function audit(
  resourceType: AuditResource,
  resourceId: string,
  operation: keyof typeof OPERATIONS,
  operator: string | undefined
): Promise<void> {
  try {
    await db.configAuditLog.create({
      data: {
        resourceType,
        resourceId,
        operation: OPERATIONS[operation],
        operatorId: operator ?? "unknown",
        operatorName: operator ?? "unknown",
      },
    });
  } catch (error) {
    console.error("[deploy] audit failed", error);
  }
}
