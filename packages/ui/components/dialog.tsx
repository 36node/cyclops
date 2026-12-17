"use client";

import type { ComponentProps } from "react";

import { dialogKeyboard } from "./dialog-keyboard";
import { DialogContent as BaseDialogContent } from "./shadcn/dialog";

export * from "./shadcn/dialog";

export function DialogContent({
  onKeyDown,
  onEscapeKeyDown,
  onOpenAutoFocus,
  ...props
}: ComponentProps<typeof BaseDialogContent>) {
  return (
    <BaseDialogContent
      {...props}
      onEscapeKeyDown={(event) => {
        dialogKeyboard.onEscapeKeyDown(event);
        if (!event.defaultPrevented) {
          onEscapeKeyDown?.(event);
        }
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        dialogKeyboard.onKeyDown(event);
      }}
      onOpenAutoFocus={(event) => {
        onOpenAutoFocus?.(event);
        dialogKeyboard.onOpenAutoFocus(event);
      }}
    />
  );
}
