import { getUserSafe } from "@repo/services/auth";
import { SidebarInset, SidebarProvider } from "@repo/ui";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { Header } from "@/components/header";
import { AppSidebar } from "@/components/sidebar";
import { loadSession } from "@/stargate";
import { routes } from "./routes";

type AppLayoutProperties = {
  readonly children: ReactNode;
  readonly detail: ReactNode;
};

const AppLayout = async ({ children, detail }: AppLayoutProperties) => {
  const session = await loadSession();
  if (!session) {
    redirect("/sign-in");
  }
  const userId = session.subject;
  const user = await getUserSafe(userId);
  if (!user) {
    redirect("/sign-in");
  }

  return (
    <SidebarProvider>
      <AppSidebar routes={routes} user={user} />
      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <Header />
        <div className="relative flex-1 overflow-hidden">
          <main className="scrollbar-custom h-full overflow-y-auto p-6">
            <Suspense>{children}</Suspense>
          </main>
          <Suspense>{detail}</Suspense>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
};

export default AppLayout;
