"use client";

import { Button } from "@repo/design/components/ui/button";
import { fonts } from "@repo/design/lib/fonts";
import type NextError from "next/error";

type GlobalErrorProperties = {
  readonly error: NextError & { digest?: string };
  readonly reset: () => void;
};

const GlobalError = ({ error, reset }: GlobalErrorProperties) => {
  // Intentionally do not report to Sentry in this app.
  if (process.env.NODE_ENV !== "production") {
    console.error(error);
  }

  return (
    <html className={fonts} lang="en">
      <body>
        <h1>Oops, something went wrong</h1>
        <Button onClick={() => reset()}>Try again</Button>
      </body>
    </html>
  );
};

export default GlobalError;
