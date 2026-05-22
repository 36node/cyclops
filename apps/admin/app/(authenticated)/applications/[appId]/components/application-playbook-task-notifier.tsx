"use client";

import { toast } from "@repo/ui";
import { useEffect, useRef } from "react";

import type { ApplicationDeployTaskSummary } from "@/features/application";

const RECENT_ERROR_THRESHOLD_MS = 10 * 60 * 1000;
const TOASTED_TASKS_KEY = "cyclops:application-deploy:error-toasted";

type ApplicationPlaybookTaskNotifierProps = {
  deployTask?: ApplicationDeployTaskSummary;
};

function readToastedTaskIds() {
  try {
    const value = JSON.parse(sessionStorage.getItem(TOASTED_TASKS_KEY) ?? "[]");
    if (!Array.isArray(value)) {
      return new Set<string>();
    }
    return new Set(
      value.filter((item): item is string => typeof item === "string")
    );
  } catch {
    return new Set<string>();
  }
}

function writeToastedTaskIds(ids: Set<string>) {
  sessionStorage.setItem(TOASTED_TASKS_KEY, JSON.stringify([...ids]));
}

function isRecentError(task: ApplicationDeployTaskSummary) {
  const updatedAt = Date.parse(task.updatedAt);
  return (
    Number.isFinite(updatedAt) &&
    Date.now() - updatedAt <= RECENT_ERROR_THRESHOLD_MS
  );
}

export function ApplicationPlaybookTaskNotifier({
  deployTask,
}: ApplicationPlaybookTaskNotifierProps) {
  const activeTaskIdsRef = useRef(new Set<string>());

  useEffect(() => {
    if (!deployTask) {
      return;
    }

    if (deployTask.status === "PENDING" || deployTask.status === "RUNNING") {
      activeTaskIdsRef.current.add(deployTask.id);
      return;
    }

    if (deployTask.status !== "ERROR") {
      return;
    }

    const toastedTaskIds = readToastedTaskIds();
    if (toastedTaskIds.has(deployTask.id)) {
      return;
    }

    const observedActive = activeTaskIdsRef.current.has(deployTask.id);
    if (!(observedActive || isRecentError(deployTask))) {
      return;
    }

    const actionLabel = deployTask.action === "uninstall" ? "卸载" : "部署";
    toast.error(`${actionLabel}失败，请查看任务日志`);
    toastedTaskIds.add(deployTask.id);
    writeToastedTaskIds(toastedTaskIds);
  }, [deployTask]);

  return null;
}
