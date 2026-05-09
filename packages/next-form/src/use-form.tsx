"use client";

import { useMemo } from "react";
import { useFormContext as useRHFContext } from "react-hook-form";
import type { z } from "zod";

import { useFormContext } from "./context";
import type { FormZodType, UseFormReturn } from "./types";

// Hook 只能在 Form 组件内部使用
export function useForm<TSchema extends FormZodType>(): UseFormReturn<TSchema> {
  const formContext = useFormContext<TSchema>();
  const rhfContext = useRHFContext<z.infer<TSchema>>();

  // 优先使用 Form Context 中的 form 实例
  const form = formContext?.form || rhfContext;

  if (!form) {
    throw new Error("useForm 必须在 Form 组件内部使用");
  }

  const {
    control,
    formState,
    watch,
    setValue,
    getValues,
    reset,
    setError,
    clearErrors,
    setFocus,
    trigger,
    handleSubmit,
  } = form;

  // 包装为简化 API
  return useMemo(() => {
    // 创建类型安全的包装函数
    // biome-ignore lint/suspicious/noExplicitAny: RHF watch name type compatibility
    const wrappedWatch = ((name?: any) =>
      name ? watch(name) : watch()) as UseFormReturn<TSchema>["watch"];

    // biome-ignore lint/suspicious/noExplicitAny: RHF setValue name/value type compatibility
    const wrappedSetValue = ((name: any, value: any) =>
      setValue(name, value, {
        shouldDirty: true,
        shouldValidate: true,
      })) as UseFormReturn<TSchema>["setValue"];

    // biome-ignore lint/suspicious/noExplicitAny: RHF getValues name type compatibility
    const wrappedGetValue = ((name: any) =>
      getValues(name)) as UseFormReturn<TSchema>["getValue"];

    // Compute status from form state
    const computeStatus = (): "idle" | "pending" | "success" | "fail" => {
      if (formState.isSubmitting) {
        return "pending";
      }
      if (formState.isSubmitSuccessful) {
        return "success";
      }
      if (Object.keys(formState.errors).length > 0) {
        return "fail";
      }
      return "idle";
    };

    return {
      // 状态
      isDirty: formState.isDirty,
      status: computeStatus(),
      errors: formState.errors,
      message: formState.errors?.root?.message,

      // 核心方法
      watch: wrappedWatch,
      setValue: wrappedSetValue,
      getValue: wrappedGetValue,
      getData: () => getValues(),
      // biome-ignore lint/suspicious/noExplicitAny: RHF reset data type compatibility
      reset: (data?: any) => reset(data),
      // biome-ignore lint/suspicious/noExplicitAny: RHF setError name/error type compatibility
      setError: (name: any, error: any) => setError(name, error),
      // biome-ignore lint/suspicious/noExplicitAny: RHF clearErrors name type compatibility
      clearErrors: (name?: any) => clearErrors(name),
      // biome-ignore lint/suspicious/noExplicitAny: RHF setFocus name type compatibility
      setFocus: (name: any) => setFocus(name),

      // 逃生舱 - 透传 RHF 核心功能
      control,
      formState,
      trigger,
      handleSubmit,
    } as unknown as UseFormReturn<TSchema>;
  }, [
    formState,
    watch,
    setValue,
    getValues,
    reset,
    setError,
    clearErrors,
    setFocus,
    trigger,
    handleSubmit,
    control,
  ]);
}
