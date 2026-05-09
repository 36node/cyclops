"use client";

import { Button } from "@repo/ui";
import { AlertCircleIcon } from "lucide-react";
import { useEffect } from "react";

export type PageErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
  title?: string;
  message?: string;
};

export function PageError({
  error,
  reset,
  title = "加载页面时出错",
  message,
}: PageErrorProps) {
  useEffect(() => {
    console.error("Page error:", error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center gap-4 py-16">
      <AlertCircleIcon className="h-12 w-12 text-destructive" />
      <div className="text-center">
        <h2 className="font-semibold text-lg">{title}</h2>
        <p className="mt-1 text-muted-foreground text-sm">
          {message || error.message || "请稍后重试或联系管理员"}
        </p>
      </div>
      <Button onClick={reset} variant="outline">
        重新加载
      </Button>
    </div>
  );
}
