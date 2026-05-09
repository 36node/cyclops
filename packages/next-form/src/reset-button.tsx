"use client";

import React from "react";
import { useFormContext as useRHFContext } from "react-hook-form";

import type { ResetButtonProps } from "./types";
import { cn } from "./utils/cn";

export function ResetButton({
  children = "重置",
  className,
  data,
  asChild,
  onClick,
  ref,
  ...props
}: ResetButtonProps & { ref?: React.Ref<HTMLButtonElement> }) {
  const rhf = useRHFContext();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    onClick?.(e);
    if (e.defaultPrevented) {
      return;
    }
    if (rhf) {
      // data 存在时重置为该值，否则重置为默认值
      // biome-ignore lint/suspicious/noExplicitAny: reset data can be any form values shape
      rhf.reset(data as any);
    }
  };

  // asChild: 复用外部 Button，只注入 onClick
  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<Record<string, unknown>>;
    return React.cloneElement(child, {
      ref,
      type: "button",
      ...props,
      onClick: (ev: React.MouseEvent<HTMLButtonElement>) => {
        if (typeof child.props?.onClick === "function") {
          child.props.onClick(ev);
        }
        if (!ev?.defaultPrevented) {
          handleClick(ev);
        }
      },
    });
  }

  return (
    <button
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap rounded-md font-medium text-sm",
        "ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2",
        "focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
        "box-border h-9 gap-2 border bg-background px-4 py-2 hover:bg-accent hover:text-accent-foreground",
        className
      )}
      onClick={handleClick}
      ref={ref}
      type="button"
      {...props}
    >
      {children}
    </button>
  );
}
