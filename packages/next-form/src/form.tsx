"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import isEqual from "fast-deep-equal";
import { useCallback, useEffect, useImperativeHandle, useRef } from "react";
import {
  FormProvider as RHFProvider,
  useForm as useRHF,
} from "react-hook-form";
import type { z } from "zod";

import { getNextFormConfig } from "./config";
import { FormProvider } from "./context";
import { FormMessage } from "./form-components";
import type {
  ActionInputMode,
  ActionResult,
  ChangeInfo,
  FormProps,
  FormZodType,
} from "./types";
import { cn } from "./utils";

export function Form<
  T extends FormZodType,
  M extends ActionInputMode = "data",
>({
  action,
  actionInput,
  onSubmit,
  onSuccess,
  onFail,
  onChange,
  onChangeDebounceDelay,
  schema,
  defaultValue,
  value,
  children,
  className,
  id,
  errorMap,
  requireMark,
  ref,
  ...props
}: FormProps<T, M>) {
  const resolverOptions =
    (errorMap ?? getNextFormConfig().errorMap)
      ? { error: errorMap ?? getNextFormConfig().errorMap }
      : undefined;
  const resolver = schema ? zodResolver(schema, resolverOptions) : undefined;
  const form = useRHF<z.infer<T>>({
    // biome-ignore lint/suspicious/noExplicitAny: zodResolver returns Resolver<input<T>> but useRHF expects Resolver<output<T>>
    resolver: resolver as any,
    ...(defaultValue && { defaultValues: defaultValue }),
    // biome-ignore lint/suspicious/noExplicitAny: DefaultValues<z.infer<T>> not assignable to RHF values option type
    ...(value && { values: value as any }),
  });

  // biome-ignore lint/suspicious/noExplicitAny: RHF UseFormReturn type needs cast for FormContextType compatibility
  const formCtx = { form: form as any, mode: "client" as const };

  // 受控值同步相关引用
  const lastValueRef = useRef(value);
  // 表单元素引用，用于在 formData 模式下直接获取原生 FormData
  const formElRef = useRef<HTMLFormElement>(null);

  // 简单防抖实现
  // biome-ignore lint/suspicious/noExplicitAny: debounce callback accepts any arguments
  const useDebounce = (callback: (...args: any[]) => void, delay?: number) => {
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined
    );

    return useCallback(
      // biome-ignore lint/suspicious/noExplicitAny: debounce forwards any arguments
      (...args: any[]) => {
        if (!delay) {
          callback(...args);
          return;
        }
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
        }
        timeoutRef.current = setTimeout(() => callback(...args), delay);
      },
      [callback, delay]
    );
  };

  // 使用防抖和变更信息
  // biome-ignore lint/suspicious/noExplicitAny: form data shape varies by schema
  const debouncedOnChange = useDebounce((data: any, changeInfo: ChangeInfo) => {
    onChange?.(data, formCtx, changeInfo);
  }, onChangeDebounceDelay);

  // 监听表单变化
  useEffect(() => {
    if (!onChange) {
      return;
    }
    const subscription = form.watch((values, { name, type }) => {
      const changeInfo: ChangeInfo = {
        fieldName: name,
        source: type === "change" ? "user" : "sync",
        timestamp: Date.now(),
      };
      debouncedOnChange(values, changeInfo);
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [form, onChange, debouncedOnChange]);

  // 受控值同步
  useEffect(() => {
    // 仅同步 value，不同步 defaultValue
    if (
      value &&
      !form.formState.isSubmitting &&
      !form.formState.isSubmitSuccessful &&
      value !== lastValueRef.current
    ) {
      const currentValues = form.getValues();
      if (!isEqual(value, currentValues)) {
        // 使用微队列确保在提交完成后执行
        queueMicrotask(() => {
          if (!form.formState.isSubmitting) {
            form.reset(value, {
              keepErrors: false, // 清除错误
              keepDirty: false, // 重置脏状态
              keepTouched: false, // 重置触摸状态
            });
            lastValueRef.current = value;
          }
        });
      }
    }
  }, [value, form]);

  // 处理提交
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: form submit handler requires handling multiple cases (onSubmit, action, errors, catch)
  const handleSubmit = form.handleSubmit(async (rawData) => {
    const data = rawData as z.infer<T>;
    try {
      let result: ActionResult | undefined;

      // onSubmit 返回 false 时中断，不继续执行 action
      if (onSubmit) {
        const proceed = await onSubmit(data, formCtx);
        if (proceed === false) {
          return;
        }
      }

      if (action) {
        // 仅当 actionInput === 'formData' 时，直接使用原生 FormData
        const payload =
          actionInput === "formData"
            ? new FormData(formElRef.current as HTMLFormElement)
            : data;
        // biome-ignore lint/suspicious/noExplicitAny: RHF action payload type compatibility
        result = await action(payload as any);
      } else {
        return;
      }

      if (result.success) {
        onSuccess?.(result, formCtx);
      } else {
        const { message, details } = result.error ?? {};
        let hasFieldErrors = false;
        if (details) {
          for (const [field, msg] of Object.entries(details)) {
            if (msg) {
              // biome-ignore lint/suspicious/noExplicitAny: RHF setError field name type compatibility
              form.setError(field as any, { message: msg });
            }
          }
          hasFieldErrors = Object.keys(details).length > 0;
        }
        if (message && !hasFieldErrors) {
          form.setError("root.form", { message });
        }
        onFail?.(result, formCtx);
      }
    } catch (error: unknown) {
      // Allow Next.js redirect errors to bubble so navigation proceeds.
      if (error instanceof Error && error.message === "NEXT_REDIRECT") {
        throw error;
      }

      const message = error instanceof Error ? error.message : "操作失败";
      const failResult: ActionResult = {
        success: false,
        error: { code: "INTERNAL_ERROR", message },
      };
      form.setError("root.form", { message });
      onFail?.(failResult, formCtx);
    }
  });

  useImperativeHandle(ref, () => ({ submit: () => handleSubmit() }), [
    handleSubmit,
  ]);

  // biome-ignore lint/suspicious/noExplicitAny: RHF FormProvider spread type compatibility
  const rhfProviderProps = form as any;

  return (
    <FormProvider value={{ ...formCtx, schema, requireMark }}>
      <RHFProvider {...rhfProviderProps}>
        <form
          className={cn("group flex min-w-0 flex-col gap-5", className)}
          id={id}
          onSubmit={handleSubmit}
          ref={formElRef}
          {...props}
        >
          {form.formState.errors.root?.form?.message && (
            <FormMessage aria-live="polite" role="alert">
              {form.formState.errors.root.form.message}
            </FormMessage>
          )}
          {children}
        </form>
      </RHFProvider>
    </FormProvider>
  );
}
