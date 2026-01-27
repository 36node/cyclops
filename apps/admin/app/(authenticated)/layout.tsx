import { SidebarProvider } from "@repo/design/components/ui/sidebar";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getAdminSession } from "@/lib/session";
import { GlobalSidebar } from "./components/sidebar";

type AppLayoutProperties = {
  readonly children: ReactNode;
};

const AppLayout = async ({ children }: AppLayoutProperties) => {
  const session = await getAdminSession();
  if (!session) {
    redirect("/sign-in");
  }

  return (
    <SidebarProvider>
      <GlobalSidebar>{children}</GlobalSidebar>
    </SidebarProvider>
  );
};

export default AppLayout;
