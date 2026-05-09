"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import type { Project } from "@repo/services/container";
import { ContainerProjectType } from "@repo/services/container";
import { DetailLink } from "@repo/ui";

const columnHelper = createColumnHelper<Project>();

export const columns = [
  columnHelper.accessor("name", {
    header: "名称",
    cell: ({ row }) => {
      const { projectId, name } = row.original;
      return (
        <DetailLink
          className="text-blue-500"
          href={`/container-project/${projectId}`}
        >
          {name}
        </DetailLink>
      );
    },
    enableHiding: true,
  }),
  columnHelper.accessor("type", {
    header: "类型",
    cell: ({ getValue }) => ContainerProjectType[getValue()] ?? getValue(),
    enableHiding: true,
  }),
  columnHelper.accessor("repoCount", {
    header: "镜像仓库数量",
    enableHiding: true,
  }),
  columnHelper.accessor("createdAt", {
    header: "创建时间",
    cell: ({ getValue }) => (
      <div className="w-full text-right tabular-nums">
        {ymdhms(new Date(getValue()))}
      </div>
    ),
    enableHiding: true,
    meta: { align: "right" },
  }),
] as ColumnDef<Project>[];
