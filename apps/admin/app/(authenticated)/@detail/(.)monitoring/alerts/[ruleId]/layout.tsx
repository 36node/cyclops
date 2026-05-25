import { InterceptedWrapper } from "@repo/ui";
import type { ReactNode } from "react";

export default function InterceptedAlertDetailLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <InterceptedWrapper pathPrefix="/monitoring/alerts/">
      {children}
    </InterceptedWrapper>
  );
}
