import { match as matchLocale } from "@formatjs/intl-localematcher";
import Negotiator from "negotiator";
import type { NextRequest } from "next/server";
import { createI18nMiddleware } from "next-international/middleware";

export type I18nMiddlewareOptions = {
  locales: readonly string[];
  defaultLocale: string;
};

/**
 * 检查是否为有效的 locale 字符串
 * 排除 * 和空字符串等无效值
 */
function isValidLocale(locale: string): boolean {
  if (!locale || locale === "*") {
    return false;
  }

  try {
    Intl.getCanonicalLocales(locale);
    return true;
  } catch {
    return false;
  }
}

/**
 * 创建国际化中间件
 */
export function createInternationalizationMiddleware(
  options: I18nMiddlewareOptions
) {
  const { locales, defaultLocale } = options;
  const localeArray = [...locales];

  const I18nMiddleware = createI18nMiddleware({
    locales: localeArray,
    defaultLocale,
    urlMappingStrategy: "rewriteDefault",
    resolveLocaleFromRequest: (request: NextRequest) => {
      try {
        const headers = Object.fromEntries(request.headers.entries());
        const negotiator = new Negotiator({ headers });
        const acceptedLanguages = negotiator.languages();

        // 过滤掉无效的 locale 值（如 * 或空字符串）
        const validLanguages = acceptedLanguages.filter(isValidLocale);

        // 如果没有有效的语言，使用默认语言
        if (validLanguages.length === 0) {
          return defaultLocale;
        }

        const matchedLocale = matchLocale(
          validLanguages,
          localeArray,
          defaultLocale
        );

        return matchedLocale;
      } catch {
        // 发生任何错误时，返回默认语言
        return defaultLocale;
      }
    },
  });

  return (request: NextRequest) => I18nMiddleware(request);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};

//https://nextjs.org/docs/app/building-your-application/routing/internationalization
//https://github.com/vercel/next.js/tree/canary/examples/i18n-routing
//https://github.com/QuiiBz/next-international
//https://next-international.vercel.app/docs/app-middleware-configuration
