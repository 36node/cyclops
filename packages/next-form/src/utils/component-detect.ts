import type React from "react";

// 需要记录在缓存键中的属性列表
const CACHE_KEY_PROPS = ["type"];

/**
 * 获取组件名称
 */
export function getComponentName(type: unknown): string {
  if (typeof type === "string") {
    return type;
  }
  if (typeof type === "function") {
    return (
      (type as { displayName?: string }).displayName || type.name || "Component"
    );
  }
  return "Component";
}

/**
 * 为缓存生成组件特征键
 */
export function getComponentCacheKey(element: React.ReactElement): string {
  const type = element.type;
  const name = getComponentName(type);
  const props = element.props as Record<string, unknown>;

  // 收集需要记录的属性
  const attributes: string[] = [];
  for (const propName of CACHE_KEY_PROPS) {
    const propValue = props[propName];
    if (propValue !== undefined && propValue !== null) {
      // 转换为字符串并处理特殊字符
      const valueStr = String(propValue).replace(/["[\]]/g, "");
      attributes.push(`[${propName}="${valueStr}"]`);
    }
  }

  // 生成缓存键
  return name + attributes.join("");
}
