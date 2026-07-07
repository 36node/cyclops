"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import type { ApplicationPlaybookAction } from "@/features/application";
import { useDeployLogsController } from "./application-deploy-logs-controller";

const LEGACY_FLAG_KEY = "open-deploy-logs";
const FLAG_KEY = "open-operation-logs";
const TASK_KEY = "task-id";
const ACTION_KEY = "action";

function parseAction(value: string | null): ApplicationPlaybookAction {
  return value === "uninstall" ? "uninstall" : "deploy";
}

export function ApplicationDeployLogsAutoOpen() {
  const { openWithAction, openWithTask } = useDeployLogsController();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const consumedTaskIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (search.get(FLAG_KEY) !== "1" && search.get(LEGACY_FLAG_KEY) !== "1") {
      return;
    }

    const action = parseAction(search.get(ACTION_KEY));
    const taskId = search.get(TASK_KEY);
    const consumeKey = taskId ? `${action}:${taskId}` : action;
    if (consumedTaskIdRef.current === consumeKey) {
      return;
    }

    consumedTaskIdRef.current = consumeKey;
    if (taskId) {
      openWithTask(action, taskId);
    } else {
      openWithAction(action);
    }

    const next = new URLSearchParams(search);
    next.delete(FLAG_KEY);
    next.delete(LEGACY_FLAG_KEY);
    next.delete(TASK_KEY);
    next.delete(ACTION_KEY);
    const query = next.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}`, {
      scroll: false,
    });
  }, [openWithAction, openWithTask, pathname, router, search]);

  return null;
}
