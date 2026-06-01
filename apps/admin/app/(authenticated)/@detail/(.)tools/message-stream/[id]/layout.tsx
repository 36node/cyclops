import { InterceptedWrapper } from "@repo/ui";
import type { ReactNode } from "react";

export default function InterceptedMessageDetailLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <InterceptedWrapper pathPrefix="/tools/message-stream/">
      {children}
    </InterceptedWrapper>
  );
}
