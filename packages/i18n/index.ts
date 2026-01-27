import "server-only";

export type LocaleConfig = {
  source: string;
  targets: string[];
};

/**
 * 从 languine 配置创建 locales 数组
 */
export function createLocales<T extends LocaleConfig>(config: T) {
  return [config.source, ...config.targets] as const;
}

/**
 * 创建 getDictionary 工厂函数
 * @param locales - 支持的语言列表
 * @param defaultLocale - 默认语言
 * @param loadDictionary - 加载字典的函数
 */
export function createGetDictionary<T>(options: {
  locales: readonly string[];
  defaultLocale: string;
  loadDictionary: (locale: string) => Promise<T>;
  loadDefaultDictionary: () => Promise<T>;
}) {
  const { locales, loadDictionary, loadDefaultDictionary } = options;

  return async (locale: string): Promise<T> => {
    const normalizedLocale = locale.split("-")[0];

    if (!locales.includes(normalizedLocale)) {
      return loadDefaultDictionary();
    }

    try {
      return await loadDictionary(normalizedLocale);
    } catch (_error) {
      return loadDefaultDictionary();
    }
  };
}
