"use client";

import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import { Button } from "@repo/ui";

import type { ApplicationConfig } from "@/lib/fixtures";
import { ApplicationConfigRowActions } from "./row-actions";

type ApplicationConfigColumnOptions = {
  onDelete: (application: ApplicationConfig) => void;
  onEdit: (application: ApplicationConfig) => void;
  onView: (application: ApplicationConfig) => void;
};

const columnHelper = createColumnHelper<ApplicationConfig>();

export function createColumns({
  onDelete,
  onEdit,
  onView,
}: ApplicationConfigColumnOptions) {
  return [
    columnHelper.accessor("name", {
      header: "名称",
      cell: ({ row }) => {
        const application = row.original;
        return (
          <Button
            className="h-auto p-0 text-blue-500"
            onClick={() => onView(application)}
            type="button"
            variant="link"
          >
            {application.name}
          </Button>
        );
      },
      enableHiding: true,
    }),
    columnHelper.accessor("namespace", {
      header: "命名空间",
      enableHiding: true,
    }),
    columnHelper.accessor((row) => row.playbook.inventory, {
      id: "inventory",
      header: "目标集群",
      enableHiding: true,
    }),
    columnHelper.accessor((row) => row.playbook.site, {
      id: "site",
      header: "站点剧本目录",
      enableHiding: true,
      filterFn: (row, columnId, filterValue) => {
        if (!Array.isArray(filterValue) || filterValue.length === 0) {
          return true;
        }
        return filterValue.includes(row.getValue(columnId));
      },
    }),
    columnHelper.accessor((row) => row.playbook.tag, {
      id: "tag",
      header: "剧本版本",
      enableHiding: true,
      enableSorting: false,
      cell: ({ getValue }) => (
        <span className="block max-w-[240px] whitespace-normal break-all font-mono">
          {getValue()}
        </span>
      ),
    }),
    columnHelper.display({
      id: "actions",
      header: "操作",
      meta: { align: "right", width: 60 },
      cell: ({ row }) => (
        <ApplicationConfigRowActions
          application={row.original}
          onDelete={() => onDelete(row.original)}
          onEdit={() => onEdit(row.original)}
        />
      ),
    }),
  ] as ColumnDef<ApplicationConfig>[];
}
