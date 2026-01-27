import { createInternationalizationMiddleware } from "@repo/i18n/proxy";
import { createNEMO } from "@rescale/nemo";

import { defaultLocale, locales } from "./i18n";

export const config = {
  // matcher tells Next.js which routes to run the middleware on. This runs the
  // middleware on all routes except for static assets and Posthog ingest
  matcher: ["/((?!_next/static|_next/image|ingest|favicon.ico).*)"],
};

const internationalizationMiddleware = createInternationalizationMiddleware({
  locales,
  defaultLocale,
});

export const proxy = createNEMO(
  {},
  {
    before: [internationalizationMiddleware],
  }
);
