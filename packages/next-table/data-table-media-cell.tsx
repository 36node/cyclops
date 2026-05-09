"use client";

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@repo/ui/components/shadcn/avatar";
import { DetailLink } from "@repo/ui/patterns/intercepted-route";
import { CpuIcon } from "lucide-react";
import type { ComponentProps } from "react";

export type MediaCellProps = {
  /** 链接地址，不传则不渲染链接 */
  href?: ComponentProps<typeof DetailLink>["href"];
  /** 主文案（会截断），不传则显示占位 */
  text?: string;
  /** 可选缩略图，传入时左侧展示，不传则仅主文案 */
  image?: string | null;
  /** 为 true 时在文案后显示内置标识图标（带 Tooltip） */
  showBuiltinIcon?: boolean;
};

/**
 * 通用表格单元格：可选链接 + 主文案（可截断）+ 可选缩略图 + 可选内置标识
 *
 * 各字段均为可选，按需组合即可用于各类列表的展示列。
 */
export function MediaCell({
  href,
  text,
  image,
  showBuiltinIcon = false,
}: MediaCellProps) {
  const content = (
    <div className="flex min-w-0 items-center gap-1">
      <span className="truncate">{text}</span>
      {showBuiltinIcon && (
        <span title="内置">
          <CpuIcon className="size-4 shrink-0 text-yellow-500" />
        </span>
      )}
    </div>
  );

  const inner = (
    <>
      {image !== null && image !== undefined && image !== "" && (
        <Avatar className="h-6 w-6 shrink-0">
          <AvatarImage src={image} />
          <AvatarFallback />
        </Avatar>
      )}
      {content}
    </>
  );

  if (href !== null && href !== undefined) {
    return (
      <DetailLink
        className="inline-flex min-w-0 items-center gap-2 no-underline"
        href={href}
      >
        {inner}
      </DetailLink>
    );
  }

  return <div className="inline-flex min-w-0 items-center gap-2">{inner}</div>;
}
