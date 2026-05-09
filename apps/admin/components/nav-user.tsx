"use client";

import type { User } from "@repo/services/auth";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@repo/ui";
import { EllipsisVertical, UserIcon } from "lucide-react";
import { useCallback, useEffect } from "react";

import { logoutAction } from "@/app/action";

type NavUserProps = {
  user: User;
};

export function NavUser({ user }: NavUserProps) {
  const { open } = useSidebar();

  const handleSignOut = useCallback(async () => {
    await logoutAction();
  }, []);

  // 监听 Control + Command + L 快捷键
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // 使用 event.code 检测物理按键
      if (event.ctrlKey && event.metaKey && event.code === "KeyL") {
        event.preventDefault();
        event.stopPropagation();
        handleSignOut();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [handleSignOut]);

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
                <AvatarImage alt={user.username} src={user.avatar} />
                <AvatarFallback className="rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                  <UserIcon className="size-4" />
                </AvatarFallback>
              </Avatar>
              {open && (
                <>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">运维人员</span>
                    <span className="truncate text-muted-foreground text-xs">
                      {user.username}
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
            {/* <DropdownMenuItem>修改密码</DropdownMenuItem> */}
            <DropdownMenuItem onClick={handleSignOut}>
              登出
              <DropdownMenuShortcut>⌃⌘L</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
