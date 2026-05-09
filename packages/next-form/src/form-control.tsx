"use client";

import { Slot } from "@radix-ui/react-slot";
import React, { useCallback, useEffect, useMemo } from "react";
import { type Path, useController } from "react-hook-form";
import type { z } from "zod";

import { adapterRegistry } from "./adapters/registry";
import { useFormContext } from "./context";
import {
  FormDescription,
  FormItem,
  FormLabel,
  FormMessage,
} from "./form-components";
import type { FormControlProps, FormZodType } from "./types";
import { cn } from "./utils";
import { registerFieldLabel, unregisterFieldLabel } from "./utils/field-labels";

/** 首字母大写 */
function upperFirst(str: string): string {
  if (!str) {
    return str;
  }
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// ID 清理函数
const sanitizeId = (name: string): string => {
  // 将 user.name 或 items[0].title 转换为 user-name 或 items-0-title
  return name
    .replace(/[.[\]]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
};

export const FormControl = React.memo(
  <TSchema extends FormZodType, TName extends Path<z.infer<TSchema>>>(
    props: FormControlProps<TSchema, TName>
  ) => {
    const {
      name,
      children,
      valueProp: valuePropOverride,
      handlerName: handlerNameOverride,
      transform,
      label,
      tooltip,
      labelPosition = "before",
      description,
      message,
      required,
      className,
      ...restProps
    } = props;

    const formContext = useFormContext<TSchema>();

    if (!formContext?.form) {
      throw new Error("FormControl 必须在 Form 组件内部使用");
    }

    const { control } = formContext.form;
    const { field, fieldState } = useController({
      name,
      // biome-ignore lint/suspicious/noExplicitAny: RHF control type compatibility
      control: control as any,
    });

    // 获取适配器
    const adapter = useMemo(() => adapterRegistry.find(children), [children]);

    const valueProp = valuePropOverride ?? adapter?.valueProp;
    let handlerName = handlerNameOverride ?? adapter?.handlerName;
    if (!handlerName && valueProp) {
      // on + 首字母大写 valueProp + Change
      handlerName = `on${upperFirst(valueProp)}Change`;
    }

    // 处理值变化
    const handleChange = useCallback(
      // biome-ignore lint/suspicious/noExplicitAny: onChange value can be event or raw value
      (valueOrEvent: any) => {
        let nextValue = valueOrEvent;

        if (adapter?.coerceIn) {
          nextValue = adapter.coerceIn(nextValue);
        }

        // 应用自定义 transform.in
        if (transform?.in) {
          nextValue = transform.in(nextValue);
        }

        field.onChange(nextValue);
      },
      [adapter, transform, field]
    );

    // 获取显示值
    const displayValue = useMemo(() => {
      let value = field.value;

      // 应用 transform
      if (transform?.out) {
        value = transform.out(value);
      }

      // 应用适配器转换
      if (adapter?.coerceOut) {
        value = adapter.coerceOut(value);
      }

      return value;
    }, [field.value, transform, adapter]);

    // 构建子组件属性
    const childProps = useMemo(() => {
      const inputId = sanitizeId(name); // 清理后的 ID

      const baseProps: Record<string, unknown> = {
        id: inputId, // 使用清理后的 ID
        name: field.name, // 保持原始 name 不变（RHF 需要）
        onBlur: field.onBlur,
        ref: field.ref,
        "aria-invalid": !!fieldState.error,
        "aria-describedby": fieldState.error ? `${inputId}-error` : undefined,
        ...restProps,
        ...(children.props as Record<string, unknown>), // 子组件属性优先
      };

      // 安全地设置值和事件处理器
      if (valueProp) {
        baseProps[valueProp] = displayValue;
      }
      if (handlerName) {
        baseProps[handlerName] = handleChange;
      }

      return baseProps;
    }, [
      name,
      field.name,
      field.onBlur,
      field.ref,
      fieldState.error,
      // biome-ignore lint/correctness/useExhaustiveDependencies: restProps is destructured from props and intentionally included
      restProps,
      children.props,
      valueProp,
      handlerName,
      displayValue,
      handleChange,
    ]);

    // 克隆并增强子组件
    const enhancedChild = React.cloneElement(
      // biome-ignore lint/suspicious/noExplicitAny: ReactElement generic type for cloneElement compatibility
      children as React.ReactElement<any>,
      {
        // biome-ignore lint/suspicious/noExplicitAny: spread computed props into cloneElement
        ...(childProps as any),
        className: cn(
          (children.props as Record<string, unknown>)?.className as string,
          fieldState.error &&
            "aria-invalid:border-destructive aria-invalid:ring-destructive/20"
        ),
        // biome-ignore lint/suspicious/noExplicitAny: cloneElement props type compatibility
      } as any
    );

    // 将 label 注册到全局映射，用于错误消息的人性化显示
    useEffect(() => {
      registerFieldLabel(field.name, label);
      return () => unregisterFieldLabel(field.name);
    }, [field.name, label]);

    const labelNode = label && (
      <FormLabel htmlFor={sanitizeId(name)} required={required}>
        {tooltip ? (
          <span className="inline-flex items-center gap-1.5">
            <span>{label}</span>
            {tooltip}
          </span>
        ) : (
          label
        )}
      </FormLabel>
    );

    return (
      <FormItem className={className}>
        {labelPosition === "after" ? (
          <>
            <Slot>{enhancedChild}</Slot>
            {labelNode}
          </>
        ) : (
          <>
            {labelNode}
            <Slot>{enhancedChild}</Slot>
          </>
        )}
        {description && <FormDescription>{description}</FormDescription>}
        {fieldState.error && (
          <FormMessage id={`${sanitizeId(name)}-error`}>
            {fieldState.error.message || message}
          </FormMessage>
        )}
      </FormItem>
    );
  }
);

FormControl.displayName = "FormControl";
