// 简单的全局字段标签注册表（按字段路径）
// 用于在错误映射中将字段名替换为更友好的标签

const labelRegistry = new Map<string, string>();

export function registerFieldLabel(path: string, label?: string) {
  if (!path) {
    return;
  }
  if (label) {
    labelRegistry.set(path, label);
  }
}

export function unregisterFieldLabel(path: string) {
  if (!path) {
    return;
  }
  labelRegistry.delete(path);
}

export function getFieldLabel(path: string): string | undefined {
  if (!path) {
    return;
  }
  return labelRegistry.get(path);
}
