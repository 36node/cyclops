import type { $ZodRawIssue } from "zod/v4/core";

import { getFieldLabel } from "./field-labels";

// 错误消息类型
export type ErrorMessages = {
  required: (field: string) => string;
};

// 默认中文错误消息
export const zhErrorMessages: ErrorMessages = {
  required: (field) => `${field}不能为空`,
};

/**
 * 创建自定义的 Zod 错误映射（兼容 Zod v4 $ZodErrorMap 签名）
 */
export function createZodErrorMap(messages: ErrorMessages = zhErrorMessages) {
  return (issue: $ZodRawIssue): { message: string } | undefined => {
    const pathKey = (issue.path || []).join(".");
    const fieldName = getFieldLabel(pathKey) || pathKey;

    if (issue.code === "invalid_type" && "received" in issue) {
      const schemaMsg = issue.message;
      const finalMsg =
        schemaMsg && schemaMsg !== "Required"
          ? schemaMsg
          : messages.required(fieldName);
      return { message: finalMsg };
    }

    return; // fall back to default
  };
}
