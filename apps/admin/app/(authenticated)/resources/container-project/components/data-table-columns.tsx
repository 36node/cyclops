"use client";

import { ymdhms } from "@repo/lib/lang";
import { type ColumnDef, createColumnHelper } from "@repo/next-table";
import { DetailLink } from "@repo/ui";

import { ContainerProjectType } from "@/features/container/constants";
import type { Project } from "@/features/container/types";

const columnHelper = createColumnHelper<Project>();

export const columns = [
  columnHelper.accessor("name", {
    header: "名称",
    cell: ({ row }) => {
      const { name } = row.original;
      return (
        <DetailLink
          className="text-blue-500"
          href={`/resources/container-project/${name}`}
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
