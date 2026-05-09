import type React from "react";

import type { Adapter } from "../types";
import { getComponentCacheKey } from "../utils";
import { createEventAdapter } from "./base";

// 规则：detector 用于判断是否匹配，adapter 为匹配后的适配器
type Detector = (el: React.ReactElement) => boolean;
type Rule = { detector: Detector; adapter: Adapter };

const fallbackAdapter = createEventAdapter(
  "value",
  "onChange",
  // coerceIn: 从 event 中提取 value
  // biome-ignore lint/suspicious/noExplicitAny: event or raw value from various input types
  (valueOrEvent: any) => {
    const isEvent =
      valueOrEvent &&
      typeof valueOrEvent === "object" &&
      "target" in valueOrEvent;
    return isEvent ? valueOrEvent.target.value : valueOrEvent;
  },
  // coerceOut: 将 null/undefined 转换为空字符串，避免非受控警告
  (value: unknown) => (value === null || value === undefined ? "" : value)
);

/**
 * 适配器注册表
 */
class AdapterRegistry {
  // 精确注册表
  private readonly matches = new Map<string | React.ComponentType, Adapter>();

  // 规则表：按目标组件分组
  private readonly rules = new Map<string | React.ComponentType, Rule[]>();

  // 缓存表
  private readonly caches = new Map<string, Adapter>();

  // 统一注册方法
  register<T>(
    target: React.ComponentType | string,
    adapter: Adapter<T>,
    detector?: Detector
  ): void {
    this.clearCache();

    if (detector) {
      // 有 detector：添加到规则表
      const rules = this.rules.get(target) || [];
      rules.push({ detector, adapter });
      this.rules.set(target, rules);
    } else {
      // 无 detector：添加到精确匹配表
      this.matches.set(target, adapter as Adapter);
    }
  }

  /**
   * 查找适配器
   */
  find(element: React.ReactElement): Adapter {
    const type = element.type as string | React.ComponentType;
    const cacheKey = getComponentCacheKey(element);

    // 精确匹配
    const match = this.matches.get(type);
    if (match) {
      return match;
    }

    // 缓存匹配
    const cache = this.caches.get(cacheKey);
    if (cache) {
      return cache;
    }

    // 规则匹配：先尝试精确组件类型的规则
    const rules = this.rules.get(type);
    if (rules) {
      for (const { detector, adapter } of rules) {
        try {
          if (detector(element)) {
            this.caches.set(cacheKey, adapter);
            return adapter;
          }
        } catch (error) {
          // 规则异常不影响后续匹配
          console.error(error);
        }
      }
    }

    return fallbackAdapter;
  }

  /** 清理缓存 */
  clearCache(): void {
    this.caches.clear();
  }
}

// 创建全局注册表实例
export const adapterRegistry = new AdapterRegistry();

// 导出类型供扩展使用
export { AdapterRegistry };
