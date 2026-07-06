"use client";

import {
  Avatar,
  AvatarFallback,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  toast,
  useSidebar,
} from "@repo/ui";
import { EllipsisVertical, UserIcon } from "lucide-react";

/** 演练场无登录会话，侧边栏底部展示一个固定的模拟用户 */
const mockUser = {
  username: "designer@example.com",
  displayName: "设计演练场",
};

export function NavUser() {
  const { open } = useSidebar();

  return (
    <SidebarMenu className="mb-2">
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              size="lg"
            >
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                  <UserIcon className="size-4" />
                </AvatarFallback>
              </Avatar>
              {open && (
                <>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">
                      {mockUser.displayName}
                    </span>
                    <span className="truncate text-muted-foreground text-xs">
                      {mockUser.username}
                    </span>
                  </div>
                  <EllipsisVertical className="ml-auto size-4" />
                </>
              )}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            alignOffset={-8}
            className="min-w-56 rounded-lg"
            side="right"
            sideOffset={24}
          >
            <DropdownMenuLabel className="font-semibold">
              我的账户
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => toast.info("设计演练场无登录会话，此操作仅为演示")}
            >
              登出
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
