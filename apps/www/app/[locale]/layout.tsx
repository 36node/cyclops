import { DesignSystemProvider } from "@repo/design";
import { fonts } from "@repo/design/lib/fonts";
import { cn } from "@repo/design/lib/utils";
import type { ReactNode } from "react";

import { defaultLocale, getDictionary } from "@/i18n";
import { Footer } from "./components/footer";
import { Header } from "./components/header";
import "./styles.css";

type RootLayoutProperties = {
  readonly children: ReactNode;
  readonly params: Promise<{
    locale: string;
  }>;
};

const RootLayout = async ({ children, params }: RootLayoutProperties) => {
  const { locale } = await params;
  const dictionary = await getDictionary(locale);

  return (
    <html
      className={cn(fonts, "scroll-smooth")}
      lang={locale}
      suppressHydrationWarning
    >
      <body>
        <DesignSystemProvider>
          <Header defaultLocale={defaultLocale} dictionary={dictionary} />
          {children}
          <Footer />
        </DesignSystemProvider>
      </body>
    </html>
  );
};

export default RootLayout;
