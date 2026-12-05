"use client";

import { toast } from "@repo/ui";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

type Outcome<T> =
  | { success: true; data: T }
  | { success: false; error: { message: string } };

/** 执行一个 server action：失败时提示，成功后回调并刷新当前页面 */
export function useRun() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const run = <T>(
    action: () => Promise<Outcome<T>>,
    onSuccess: (data: T) => void
  ) => {
    startTransition(async () => {
      const result = await action();
      if (result.success) {
        onSuccess(result.data);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return { pending, run };
}
