import type { ZodErrorMap } from "./types";
import { createZodErrorMap } from "./utils";

// 全局配置类型
export type NextFormConfig = {
  // 全局 Zod 错误映射
  errorMap?: ZodErrorMap;
};

// 模块级单例配置（提供默认 errorMap）
let globalConfig: NextFormConfig = {
  errorMap: createZodErrorMap(),
};

export function setNextFormConfig(config: NextFormConfig) {
  globalConfig = { ...globalConfig, ...config };
}

export function getNextFormConfig(): NextFormConfig {
  return globalConfig;
}
