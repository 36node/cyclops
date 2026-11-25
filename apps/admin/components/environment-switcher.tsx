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

export type EnvironmentOption = { id: string; online: boolean };

/**
 * 顶栏的环境切换器。当前环境放在 URL 的 `env` 参数里，链接可以分享。
 * 只有一个环境时不显示。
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

  const current = searchParams.get("env");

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
      <SelectTrigger aria-label="切换环境" className="h-8 w-44">
        <SelectValue>{current ?? "全部环境"}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>全部环境</SelectItem>
        {environments.map((environment) => (
          <SelectItem key={environment.id} value={environment.id}>
            {environment.id}
            {environment.online ? "" : "（离线）"}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
