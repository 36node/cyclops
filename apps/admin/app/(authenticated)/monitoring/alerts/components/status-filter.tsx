"use client";

import { DataTableFacetedFilter } from "@repo/next-table";
import type { AlertRule, AlertRuleStatus } from "@repo/services/prometheus";
import { cn } from "@repo/ui/lib/utils";
import type { Column } from "@tanstack/react-table";

import { STATUS_COLORS } from "./constants";

function StatusDot({
  className,
  color,
}: {
  className?: string;
  color: string;
}) {
  return <span className={cn(className, "mr-0 size-1 rounded-full", color)} />;
}

const AlertingIcon = ({ className }: { className?: string }) => (
  <StatusDot className={className} color={STATUS_COLORS.ALERTING} />
);

const PendingIcon = ({ className }: { className?: string }) => (
  <StatusDot className={className} color={STATUS_COLORS.PENDING} />
);

const NormalIcon = ({ className }: { className?: string }) => (
  <StatusDot className={className} color={STATUS_COLORS.NORMAL} />
);

const statusOptions: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: AlertRuleStatus;
}[] = [
  { icon: AlertingIcon, label: "告警中", value: "ALERTING" },
  { icon: PendingIcon, label: "判定中", value: "PENDING" },
  { icon: NormalIcon, label: "正常", value: "NORMAL" },
];

type StatusFilterProps = {
  column?: Column<AlertRule, unknown>;
};

export function StatusFilter({ column }: StatusFilterProps) {
  return (
    <DataTableFacetedFilter
      column={column}
      multiple
      options={statusOptions}
      title="状态"
    />
  );
}
