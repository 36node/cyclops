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

import { CONTROL, shortName } from "./log-view";

/**
 * 日志看哪一部分：整个应用、一个服务（它的全部实例）或者一个实例。
 * 三种放在同一个下拉里单选，所以用一个字符串表示。
 */
export const ALL_SCOPE = "all";
const SERVICE_PREFIX = "s:";
const INSTANCE_PREFIX = "i:";

export const serviceScope = (name: string) => `${SERVICE_PREFIX}${name}`;
export const instanceScope = (name: string) => `${INSTANCE_PREFIX}${name}`;

export function parseScope(value: string): {
  service: string | null;
  instance: string | null;
} {
  if (value.startsWith(SERVICE_PREFIX)) {
    return { service: value.slice(SERVICE_PREFIX.length), instance: null };
  }
  if (value.startsWith(INSTANCE_PREFIX)) {
    return { service: null, instance: value.slice(INSTANCE_PREFIX.length) };
  }
  return { service: null, instance: null };
}

/**
 * Pod 属于哪个服务：Pod 名以「服务名-」开头；有几个都匹配时取名字最长的
 * （web 和 web-worker 两个服务，web-worker-xxx 属于后者）。
 */
export function serviceOf(pod: string, services: string[]): string | null {
  let best: string | null = null;
  for (const name of services) {
    if (pod.startsWith(`${name}-`) && name.length > (best?.length ?? 0)) {
      best = name;
    }
  }
  return best;
}

export type ScopeGroup = {
  /** null：认不出属于哪个服务的实例 */
  service: string | null;
  instances: { name: string; note?: string }[];
  /** 没有列出来的实例数（历史里已经不存在的实例可能有几百个） */
  hidden?: number;
};

// 对勾放在前面：shadcn 的 SelectItem 把它放在右边
const ITEM =
  "pr-2 pl-8 [&>[data-slot=select-item-indicator]]:right-auto [&>[data-slot=select-item-indicator]]:left-2";
const INSTANCE_ITEM = cn(ITEM, "pl-12 font-mono text-[12.5px]");

function instanceItems(group: ScopeGroup, release: string) {
  return (
    <>
      {group.instances.map((instance) => (
        <SelectItem
          className={INSTANCE_ITEM}
          key={instance.name}
          value={instanceScope(instance.name)}
        >
          {shortName(instance.name, release)}
          {instance.note}
        </SelectItem>
      ))}
      {group.hidden ? (
        <div className="py-1.5 pr-2 pl-12 text-muted-foreground text-xs">
          另外 {group.hidden} 个已不存在的实例没有列出，
          {group.service ? "选服务" : "选「全部服务」"}可以看到它们的日志
        </div>
      ) : null}
    </>
  );
}

/** 服务和实例合在一起的筛选框：选服务看它的全部实例，选实例只看这一个 */
export function ScopeSelect({
  groups,
  release,
  value,
  onChange,
}: {
  groups: ScopeGroup[];
  /** 应用名：显示服务和实例时去掉这个前缀 */
  release: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select onValueChange={onChange} value={value}>
      <SelectTrigger
        aria-label="服务和实例"
        className={cn(
          CONTROL,
          "w-auto min-w-[120px] shrink @max-[640px]:grow grow-0 @max-[640px]:basis-[140px] basis-[180px] [&>[data-slot=select-value]]:block [&>[data-slot=select-value]]:truncate"
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-w-[min(36rem,90vw)]">
        <SelectItem className={ITEM} value={ALL_SCOPE}>
          全部服务
        </SelectItem>
        {groups.map((group) =>
          group.service ? (
            <SelectGroup key={group.service}>
              <SelectItem
                className={cn(ITEM, "font-medium")}
                value={serviceScope(group.service)}
              >
                {shortName(group.service, release)}
              </SelectItem>
              {instanceItems(group, release)}
            </SelectGroup>
          ) : (
            <SelectGroup key="">
              <SelectLabel className="pl-8">其他实例</SelectLabel>
              {instanceItems(group, release)}
            </SelectGroup>
          )
        )}
      </SelectContent>
    </Select>
  );
}
