// 核心组件

// 适配器系统
export { adapterRegistry, createAdapter, createEventAdapter } from "./adapters";
export type { NextFormConfig } from "./config";
// 全局配置
export { getNextFormConfig, setNextFormConfig } from "./config";
// Context
export { FormProvider, useFormContext } from "./context";
export { Form } from "./form";
export {
  FormDescription,
  FormItem,
  FormLabel,
  FormMessage,
} from "./form-components";
export { FormControl } from "./form-control";
export { HiddenField } from "./hidden-field";
export { ResetButton } from "./reset-button";
export { SubmitButton } from "./submit-button";
// 类型定义
export type {
  ActionResult,
  Adapter,
  AdapterContext,
  ChangeInfo,
  FormContextType,
  FormControlProps,
  FormProps,
  FormRef,
  FormZodType,
  ResetButtonProps,
  SubmitButtonProps,
  UseFormReturn,
} from "./types";
// Hook
export { useForm } from "./use-form";
// 工具函数
export { createZodErrorMap, getComponentName, zhErrorMessages } from "./utils";
// 错误处理类型
export type { ErrorMessages } from "./utils/error-mapping";
