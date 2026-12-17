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
import { LogOutIcon, MoreHorizontalIcon, TicketIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect } from "react";

import { logoutAction } from "@/app/action";

type NavUserProps = {
  user: User;
  isAdmin: boolean;
};

export function NavUser({ user, isAdmin }: NavUserProps) {
  const { isMobile, open, setOpenMobile } = useSidebar();
  const onTokensPage = usePathname() === "/tokens";
  const displayName = user.name || user.username;
  const role = isAdmin ? "管理员" : "普通用户";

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
              aria-label={`${displayName}，${role}，更多操作`}
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              isActive={onTokensPage}
              size="lg"
              title="更多操作"
            >
              <Avatar className="size-8 rounded-lg">
                <AvatarImage alt={user.username} src={user.avatar} />
                <AvatarFallback className="rounded-lg bg-sidebar-primary font-semibold text-[13px] text-sidebar-primary-foreground">
                  {displayName.slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              {(open || isMobile) && (
                <>
                  <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{displayName}</span>
                    <span className="truncate text-muted-foreground text-xs">
                      {role}
                    </span>
                  </span>
                  <MoreHorizontalIcon aria-hidden="true" />
                </>
              )}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align={isMobile ? "start" : "end"}
            className="min-w-56 rounded-lg"
            side={isMobile ? "top" : "right"}
            sideOffset={isMobile ? 4 : 24}
          >
            <DropdownMenuLabel className="font-semibold">
              我的账户
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link
                aria-current={onTokensPage ? "page" : undefined}
                href="/tokens"
                onNavigate={() => setOpenMobile(false)}
                prefetch={false}
              >
                <TicketIcon aria-hidden="true" />
                访问令牌
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleSignOut}>
              <LogOutIcon aria-hidden="true" />
              登出
              <DropdownMenuShortcut>⌃⌘L</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
