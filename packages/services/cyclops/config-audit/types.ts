import type { ConfigAuditOperation } from "../db";

export type ConfigAuditOperator = {
  id: string;
  name: string;
};

export type CreateConfigAuditLogInput = {
  operation: ConfigAuditOperation;
  operator: ConfigAuditOperator;
  resourceId: string;
  resourceType: string;
};
