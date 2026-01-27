import { match as matchLocale } from "@formatjs/intl-localematcher";
import Negotiator from "negotiator";
import type { NextRequest } from "next/server";
import { createI18nMiddleware } from "next-international/middleware";

export type I18nMiddlewareOptions = {
  locales: readonly string[];
  defaultLocale: string;
};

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
      const headers = Object.fromEntries(request.headers.entries());
      const negotiator = new Negotiator({ headers });
      const acceptedLanguages = negotiator.languages();

      const matchedLocale = matchLocale(
        acceptedLanguages,
        localeArray,
        defaultLocale
      );

      return matchedLocale;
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
