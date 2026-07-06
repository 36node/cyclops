import { InterceptedWrapper } from "@repo/ui";
import type { ReactNode } from "react";

export default function InterceptedContainerProjectDetailLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <InterceptedWrapper pathPrefix="/resources/container-project/">
      {children}
    </InterceptedWrapper>
  );
}
