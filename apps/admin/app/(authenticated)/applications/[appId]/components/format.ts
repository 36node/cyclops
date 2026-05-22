import type { ApplicationDeployTaskSummary } from "@/features/application";

export function formatApplicationDate(value: Date | null) {
  if (!value) {
    return "--";
  }

  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}.${month}.${day}`;
}

export function emptyText(value: string | null) {
  return value || "--";
}

export type PlaybookButtonMode = "deploy" | "redeploy" | "uninstall";

export function getPlaybookLoadingLabel(mode: PlaybookButtonMode) {
  if (mode === "uninstall") {
    return "卸载中...";
  }

  return "部署中...";
}

export function isActivePlaybookTask(task?: ApplicationDeployTaskSummary) {
  return task?.status === "PENDING" || task?.status === "RUNNING";
}

export function isPlaybookTaskForMode(
  mode: PlaybookButtonMode,
  task?: ApplicationDeployTaskSummary
) {
  if (!(task && isActivePlaybookTask(task))) {
    return false;
  }

  if (mode === "uninstall") {
    return task.action === "uninstall";
  }

  return task.action === "deploy";
}
