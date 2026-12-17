"use client";

import { SidebarMenuAction, useSidebar } from "@repo/ui";
import { PlusIcon } from "lucide-react";
import Link from "next/link";

import { SIDEBAR_ACTION } from "@/components/design/styles";

export function NewAppShortcut() {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuAction asChild className={SIDEBAR_ACTION}>
      <Link
        aria-label="新建应用"
        href="/apps/new"
        onNavigate={() => setOpenMobile(false)}
        prefetch={false}
        title="新建应用"
      >
        <PlusIcon aria-hidden="true" />
      </Link>
    </SidebarMenuAction>
  );
}
