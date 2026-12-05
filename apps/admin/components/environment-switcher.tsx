"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

const ALL = "__all__";

/** online 为 null：没有登记 agent 的管理集群，没有在线状态 */
export type EnvironmentOption = { id: string; online: boolean | null };

/**
 * 顶栏的集群切换器。当前集群放在 URL 的 `env` 参数里，链接可以分享。
 * 只有一个集群时不显示。
 */
export function EnvironmentSwitcher({
  environments,
}: {
  environments: EnvironmentOption[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  if (environments.length <= 1) {
    return null;
  }

  // URL 里的值不是已知的集群时按没选处理（页面也是这样处理的）
  const selected = searchParams.get("env");
  const current = environments.some((item) => item.id === selected)
    ? selected
    : null;

  const onChange = (value: string) => {
    const params = new URLSearchParams(searchParams);
    if (value === ALL) {
      params.delete("env");
    } else {
      params.set("env", value);
    }
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  };

  return (
    <Select onValueChange={onChange} value={current ?? ALL}>
      <SelectTrigger aria-label="切换集群" className="h-8 w-44">
        <SelectValue>{current ?? "全部集群"}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>全部集群</SelectItem>
        {environments.map((environment) => (
          <SelectItem key={environment.id} value={environment.id}>
            {environment.id}
            {environment.online === false ? "（离线）" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
