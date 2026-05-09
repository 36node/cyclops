"use client";

import { LoaderCircleIcon } from "lucide-react";
import React, { useMemo, useRef } from "react";
import { useFormStatus } from "react-dom";
import { useFormState, useFormContext as useRHFContext } from "react-hook-form";

import type { SubmitButtonProps } from "./types";
import { cn } from "./utils/cn";

function getPending(
  mode: SubmitButtonProps["mode"],
  formStatusPending: boolean | undefined,
  isSubmitting: boolean
) {
  if (mode === "auto") {
    // 合并两种来源：React 19 的 formStatus 与 RHF 的 isSubmitting
    return Boolean((formStatusPending ?? false) || isSubmitting);
  }
  if (mode === "server") {
    return Boolean(formStatusPending);
  }
  if (mode === "client") {
    return Boolean(isSubmitting);
  }
  return false;
}

export function SubmitButton({
  mode = "auto",
  disabledWhenInvalid = false,
  once = false,
  children = "提交",
  className,
  disabled,
  asChild,
  ref,
  disabledWhenUnchanged = true,
  ...props
}: SubmitButtonProps & { ref?: React.Ref<HTMLButtonElement> }) {
  // 尝试获取两种状态
  const formStatus = useFormStatus(); // 原生提交状态（React 19+）
  const rhfContext = useRHFContext(); // RHF 上下文
  // 通过 useFormState 订阅 isSubmitting/isValid，确保提交时触发重渲染
  const { isSubmitting, isValid, isDirty } = useFormState({
    // biome-ignore lint/suspicious/noExplicitAny: RHF control type compatibility
    control: rhfContext?.control as any,
  });

  const formStatusPending = formStatus?.pending;
  // 智能判断 pending 状态
  const pending = useMemo(
    () => getPending(mode, formStatusPending, isSubmitting),
    [mode, formStatusPending, isSubmitting]
  );

  // once 模式：提交中锁定，提交结束后（成功或失败）解锁以便重试
  const lockedRef = useRef(false);
  const prevPendingRef = useRef(pending);
  if (once && pending && isValid) {
    lockedRef.current = true;
  }
  if (prevPendingRef.current && !pending) {
    lockedRef.current = false;
  }
  prevPendingRef.current = pending;

  const invalidDisabled = disabledWhenInvalid && rhfContext && !isValid;
  const unchangedDisabled = disabledWhenUnchanged && rhfContext && !isDirty;

  // 计算禁用状态
  const isDisabled = [
    pending,
    lockedRef.current,
    invalidDisabled,
    unchangedDisabled,
    disabled,
  ].some(Boolean);

  // asChild: 复用外部 Button 的样式，仅注入 loading 属性
  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<Record<string, unknown>>;
    return React.cloneElement(child, {
      ref,
      type: "submit",
      disabled: isDisabled || child.props.disabled,
      "aria-disabled": isDisabled || child.props["aria-disabled"],
      ...props,
      loading: (pending || child.props.loading) as boolean,
      children: child.props.children,
    });
  }

  return (
    <button
      aria-busy={pending || undefined}
      aria-disabled={isDisabled}
      className={cn(
        // 基础样式
        "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium text-sm ring-offset-background transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "disabled:pointer-events-none disabled:opacity-50",
        // 默认按钮样式
        "h-9 bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90",
        // Pending 状态样式
        pending && "cursor-not-allowed opacity-75",
        className
      )}
      data-loading={pending || undefined}
      disabled={isDisabled}
      ref={ref}
      type="submit"
      {...props}
    >
      {pending && <LoaderCircleIcon className="mr-2 h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}
