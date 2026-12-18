"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@repo/ui";
import type { ReactNode } from "react";

type OutputDialogProps = {
  open: boolean;
  title: string;
  description: string;
  text: string;
  extra?: ReactNode;
  onClose: () => void;
};

/** 展示一段等宽文本：日志、describe 输出 */
export function OutputDialog({
  open,
  title,
  description,
  text,
  extra,
  onClose,
}: OutputDialogProps) {
  return (
    <Dialog onOpenChange={(next) => !next && onClose()} open={open}>
      <DialogContent className="sm:max-w-4xl" data-dialog-info="">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {extra}
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">
          {text}
        </pre>
      </DialogContent>
    </Dialog>
  );
}
