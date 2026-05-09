import type React from "react";
import type {
  Control,
  DefaultValues,
  FieldErrors,
  Path,
  PathValue,
  UseFormReturn as RHFUseFormReturn,
} from "react-hook-form";
import type { z } from "zod";
import type { $ZodErrorMap } from "zod/v4/core";

// biome-ignore lint/suspicious/noExplicitAny: form values must be Record<string, any> to satisfy RHF FieldValues constraint
export type FormZodType = z.ZodType<Record<string, any>, Record<string, any>>;

// Zod v4 error map 类型（直接使用 Zod v4 类型）
export type ZodErrorMap = $ZodErrorMap;

/** 结构化错误信息 */
export type ActionError = {
  code: string;
  message: string;
  details?: Record<string, string>;
};

/** Action 返回结果（Discriminated Union），与 @repo/lib/action 的 makeAction 对齐 */
// biome-ignore lint/suspicious/noExplicitAny: action result data can be any shape
export type ActionResult<T = any> =
  | { success: true; data: T }
  | { success: false; error: ActionError };

// Form Context 类型
export type FormContextType<TSchema extends FormZodType = FormZodType> = {
  form?: RHFUseFormReturn<z.infer<TSchema>>;
  mode: "server" | "client";
  schema?: TSchema;
  requireMark?: "optional" | "required"; // 默认 'none', optional 显示可选标记，required 显示必填标记
};

// Adapter 上下文
export type AdapterContext = {
  // biome-ignore lint/suspicious/noExplicitAny: adapter onChange accepts any form value
  onChange: (value: any) => void;
  onBlur: () => void;
  // biome-ignore lint/suspicious/noExplicitAny: ref can point to any DOM element
  ref: React.Ref<any>;
  name: string;
};

// 增强 onChange 回调信息
export type ChangeInfo = {
  fieldName?: string; // 触发变更的字段名
  source: "user" | "sync" | "reset"; // 变更来源
  timestamp: number; // 变更时间戳
};

// 核心适配器接口
// biome-ignore lint/suspicious/noExplicitAny: adapter value type varies per component
export type Adapter<TValue = any> = {
  // 基础配置
  valueProp: string | null; // 值属性名：'value' | 'checked' | 'files' 等，null 表示不设置值属性（如文件输入）
  handlerName: string; // 事件处理器：'onChange' | 'onValueChange' | 'onCheckedChange'

  // 值处理
  getValue: (element: React.ReactElement) => TValue;
  setValue: (value: TValue, context: AdapterContext) => void;

  // 可选的值转换
  // biome-ignore lint/suspicious/noExplicitAny: coerceIn receives raw external values of unknown shape
  coerceIn?: (raw: any) => TValue;
  // biome-ignore lint/suspicious/noExplicitAny: coerceOut produces values for external consumers
  coerceOut?: (val: TValue) => any;
};

/** Form 组件 ref 句柄，用于程序化触发表单提交 */
export type FormRef = { submit: () => void };

// Form 组件属性
export type ActionInputMode = "data" | "formData";

export type ActionByMode<
  TSchema extends FormZodType,
  M extends ActionInputMode,
> = M extends "data"
  ? (data: z.infer<TSchema>) => Promise<ActionResult>
  : (data: FormData) => Promise<ActionResult>;

export type FormProps<
  TSchema extends FormZodType,
  M extends ActionInputMode = "data",
> = {
  // 基础配置
  children: React.ReactNode;
  schema?: TSchema;
  defaultValue?: DefaultValues<z.infer<TSchema>>;
  value?: DefaultValues<z.infer<TSchema>>; // 受控模式
  action?: ActionByMode<TSchema, M>; // 原生模式
  actionInput?: M; // action 输入格式，默认 'data'
  // 返回 false（或 Promise<false>）时拦截后续 action 提交
  onSubmit?: (
    data: z.infer<TSchema>,
    ctx: FormContextType<TSchema>
    // biome-ignore lint/suspicious/noConfusingVoidType: onSubmit callbacks commonly return void
  ) => void | undefined | boolean | Promise<undefined | boolean>;
  // 事件回调 - 添加可选的上下文参数
  onChange?: (
    data: Partial<z.infer<TSchema>>,
    ctx?: FormContextType<TSchema>,
    info?: ChangeInfo
  ) => void;
  onSuccess?: (result: ActionResult, ctx?: FormContextType<TSchema>) => void;
  onFail?: (result: ActionResult, ctx?: FormContextType<TSchema>) => void;
  onChangeDebounceDelay?: number; // 可选的防抖延迟（毫秒）
  // 其他配置
  className?: string;
  id?: string;
  // Zod 错误映射（可覆盖全局）
  errorMap?: ZodErrorMap;
  requireMark?: "optional" | "required"; // 默认 'none', optional 显示可选标记，required 显示必填标记
  /** 用于程序化触发表单提交（如 formRef.current?.submit()） */
  ref?: React.Ref<FormRef>;
};

// FormControl 属性
export type FormControlProps<
  TSchema extends FormZodType,
  TName extends Path<z.infer<TSchema>>,
> = {
  // 核心属性
  name: TName;
  children: React.ReactElement;

  // 可选覆盖
  // 直接指定值属性和事件处理器（优先级：props > 自动检测）
  valueProp?: string | null;
  handlerName?: string;
  transform?: {
    // biome-ignore lint/suspicious/noExplicitAny: transform input can be any event or value
    in?: (raw: any) => PathValue<z.infer<TSchema>, TName>;
    // biome-ignore lint/suspicious/noExplicitAny: transform output can be any shape for the component
    out?: (val: PathValue<z.infer<TSchema>, TName>) => any;
  };

  // UI 属性
  label?: string;
  tooltip?: React.ReactNode;
  /** label 在控件前或后，默认 before */
  labelPosition?: "after" | "before";
  description?: string;
  message?: string;
  required?: boolean;
  className?: string;
};

// useForm Hook 返回类型
export type UseFormReturn<TSchema extends FormZodType> = {
  // 状态
  isDirty: boolean;
  status: "idle" | "pending" | "success" | "fail";
  errors: FieldErrors<z.infer<TSchema>>;
  message?: string;

  // 核心方法
  watch: <TName extends Path<z.infer<TSchema>>>(
    name?: TName
  ) => TName extends undefined
    ? z.infer<TSchema>
    : PathValue<z.infer<TSchema>, TName>;
  setValue: <TName extends Path<z.infer<TSchema>>>(
    name: TName,
    value: PathValue<z.infer<TSchema>, TName>
  ) => void;
  getValue: <TName extends Path<z.infer<TSchema>>>(
    name: TName
  ) => PathValue<z.infer<TSchema>, TName>;
  getData: () => z.infer<TSchema>;
  reset: (data?: Partial<z.infer<TSchema>>) => void;
  setError: (name: Path<z.infer<TSchema>>, error: { message: string }) => void;
  /** 清除错误；不传 name 时清除全部，传 name 时仅清除该字段 */
  clearErrors: (name?: Path<z.infer<TSchema>>) => void;
  setFocus: (name: Path<z.infer<TSchema>>) => void;

  // 逃生舱（透传 RHF 核心功能）
  control: Control<z.infer<TSchema>>;
  formState: ReturnType<
    typeof import("react-hook-form").useFormState<z.infer<TSchema>>
  >;
  trigger: () => Promise<boolean>;
  handleSubmit: ReturnType<
    typeof import("react-hook-form").useForm<z.infer<TSchema>>
  >["handleSubmit"];
};

// SubmitButton 属性
export type SubmitButtonProps =
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    mode?: "auto" | "server" | "client"; // 默认 'auto'
    disabledWhenInvalid?: boolean;
    asChild?: boolean;
    once?: boolean; // 一旦触发提交就永久 disabled，适用于 Dialog/Sheet 等提交后关闭的场景
    disabledWhenUnchanged?: boolean; // 表单未改动时 disabled，默认 true
  };

// ResetButton 属性
export type ResetButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  // 重置到的目标值；不传则重置为默认值
  // biome-ignore lint/suspicious/noExplicitAny: reset data can be any form values shape
  data?: any;
  asChild?: boolean;
};
