import { createGetDictionary } from "@repo/i18n";

import { env } from "@/env";
import { locales } from "./config";
import type zh from "./dictionaries/zh.json";

export type Dictionary = typeof zh;

export { locales } from "./config";

export const defaultLocale = env.DEFAULT_LOCALE;

export const getDictionary = createGetDictionary<Dictionary>({
  locales,
  defaultLocale,
  loadDictionary: (locale: string) =>
    import(`./dictionaries/${locale}.json`).then((mod) => mod.default),
  loadDefaultDictionary: () =>
    import(`./dictionaries/${defaultLocale}.json`).then((mod) => mod.default),
});
