import { cn } from "@repo/ui";
import {
  CircleCheckIcon,
  CircleDotDashedIcon,
  CircleXIcon,
  OctagonAlertIcon,
  TriangleAlertIcon,
} from "lucide-react";

import type { ApplicationServiceInstanceStatus } from "@/features/application";

const statusConfig = {
  Warning: {
    className: "text-yellow-500",
    icon: TriangleAlertIcon,
  },
  Running: {
    className: "text-emerald-500",
    icon: CircleCheckIcon,
  },
  Terminating: {
    className: "text-orange-500",
    icon: CircleDotDashedIcon,
  },
  CrashLoopBackOff: {
    className: "text-destructive",
    icon: OctagonAlertIcon,
  },
  Error: {
    className: "text-destructive",
    icon: CircleXIcon,
  },
  Completed: {
    className: "text-muted-foreground",
    icon: CircleCheckIcon,
  },
} satisfies Record<
  ApplicationServiceInstanceStatus,
  { className: string; icon: typeof CircleCheckIcon }
>;

export function ApplicationInstanceStatusIcon({
  status,
}: {
  status: ApplicationServiceInstanceStatus;
}) {
  const config = statusConfig[status];
  const Icon = config.icon;

  return <Icon className={cn("size-4", config.className)} />;
}
