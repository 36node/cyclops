"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { useDeployLogsController } from "./application-deploy-logs-controller";

const FLAG_KEY = "open-deploy-logs";
const TASK_KEY = "task-id";

export function ApplicationDeployLogsAutoOpen() {
  const { openWithTask } = useDeployLogsController();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const consumedTaskIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (search.get(FLAG_KEY) !== "1") {
      return;
    }

    const taskId = search.get(TASK_KEY);
    if (!taskId || consumedTaskIdRef.current === taskId) {
      return;
    }

    consumedTaskIdRef.current = taskId;
    openWithTask(taskId);

    const next = new URLSearchParams(search);
    next.delete(FLAG_KEY);
    next.delete(TASK_KEY);
    const query = next.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}`, {
      scroll: false,
    });
  }, [openWithTask, pathname, router, search]);

  return null;
}
