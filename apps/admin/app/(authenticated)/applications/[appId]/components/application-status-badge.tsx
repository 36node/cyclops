import { Badge, cn } from "@repo/ui";

import type { ApplicationServiceStatus } from "@/features/application";

const statusConfig = {
  PENDING: {
    className: "border-transparent bg-yellow-500 text-white",
    label: "待部署",
  },
  RUNNING: {
    className: "border-transparent bg-lime-500 text-white",
    label: "运行中",
  },
  TERMINATING: {
    className: "border-transparent bg-orange-500 text-white",
    label: "停止中",
  },
  STOPPED: {
    className: "border-transparent bg-zinc-500 text-white",
    label: "已停止",
  },
  DISABLED: {
    className: "border-transparent bg-zinc-500 text-white",
    label: "禁用中",
  },
  ERROR: {
    className: "border-transparent bg-red-500 text-white",
    label: "异常",
  },
} satisfies Record<
  ApplicationServiceStatus,
  { className: string; label: string }
>;

const deployingConfig = {
  className: "border-transparent bg-zinc-500 text-white",
  label: "部署中",
};

const uninstallingConfig = {
  className: "border-transparent bg-orange-500 text-white",
  label: "卸载中",
};

export function ApplicationStatusBadge({
  isInitialDeploying,
  isUninstalling,
  status,
}: {
  isInitialDeploying?: boolean;
  isUninstalling?: boolean;
  status: ApplicationServiceStatus;
}) {
  let config = statusConfig[status];

  if (isInitialDeploying) {
    config = deployingConfig;
  }

  if (isUninstalling) {
    config = uninstallingConfig;
  }

  return (
    <Badge className={cn("rounded-md font-semibold", config.className)}>
      {config.label}
    </Badge>
  );
}
