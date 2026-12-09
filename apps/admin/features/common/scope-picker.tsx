"use client";

import type { UsableNamespace } from "@repo/services/deploy";
import {
  cn,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";

type ScopePickerProps = {
  namespaces: UsableNamespace[];
  /** `集群/命名空间` */
  value: string;
  onChange: (value: string) => void;
  /** 触发按钮的高度：表单里 36px，页面右上角 44px */
  size?: "field" | "page";
  id?: string;
  className?: string;
};

export const scopeValue = (item: UsableNamespace) =>
  `${item.environmentId}/${item.name}`;

function groupByCluster(namespaces: UsableNamespace[]) {
  const groups = new Map<string, UsableNamespace[]>();
  for (const item of namespaces) {
    groups.set(item.environmentId, [
      ...(groups.get(item.environmentId) ?? []),
      item,
    ]);
  }
  return [...groups.entries()];
}

/** 名字以 * 结尾的是模式的模板（只在「凭证与 Secrets」里出现），有 pattern 的是从模式派生的 */
function kindLabel(item: UsableNamespace): string {
  if (item.name.endsWith("*")) {
    return "模板";
  }
  if (item.pattern) {
    return "派生";
  }
  return item.kind === "personal" ? "个人" : "共享";
}

const ITEM =
  "h-[34px] rounded-md py-0 pl-[22px] font-mono text-[13px] data-[state=checked]:bg-accent data-[state=checked]:font-semibold [&>span:last-child]:flex-1 [&_svg]:!text-foreground";

/** 选集群与命名空间：按集群分组，触发按钮上写成「集群 / 命名空间」两段 */
export function ScopePicker({
  namespaces,
  value,
  onChange,
  size = "field",
  id,
  className,
}: ScopePickerProps) {
  const [cluster = "", namespace = ""] = value.split("/");
  return (
    <Select onValueChange={onChange} value={value}>
      <SelectTrigger
        aria-label="集群与命名空间"
        className={cn(
          "rounded-lg font-mono shadow-none",
          size === "page" ? "data-[size=default]:h-11" : "w-full",
          className
        )}
        id={id}
      >
        <SelectValue placeholder="没有可用的集群">
          <span className="text-muted-foreground">{cluster}</span>
          <span aria-hidden="true" className="text-muted-foreground">
            /
          </span>
          <span className="font-semibold">{namespace}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        align={size === "page" ? "end" : "start"}
        className="min-w-60 rounded-[10px] p-0.5"
      >
        {groupByCluster(namespaces).map(([name, items]) => (
          <SelectGroup key={name}>
            <SelectLabel className="flex items-center justify-between gap-4 px-2 pt-2 pb-1">
              <span className="font-mono">{name}</span>
              {!items[0]?.online && (
                <span className="text-destructive">agent 离线</span>
              )}
            </SelectLabel>
            {items.map((item) => (
              <SelectItem
                className={ITEM}
                key={scopeValue(item)}
                value={scopeValue(item)}
              >
                <span className="flex-1">{item.name}</span>
                <span className="font-normal font-sans text-muted-foreground text-xs">
                  {kindLabel(item)}
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
