"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@repo/ui";
import { EllipsisIcon } from "lucide-react";
import { useState } from "react";

import type { ApplicationConfig } from "@/lib/fixtures";

type ApplicationConfigRowActionsProps = {
  application: ApplicationConfig;
  onDelete: () => void;
  onEdit: () => void;
};

export function ApplicationConfigRowActions({
  application,
  onDelete,
  onEdit,
}: ApplicationConfigRowActionsProps) {
  const [deleteOpen, setDeleteOpen] = useState(false);

  function submitDelete() {
    setDeleteOpen(false);
    onDelete();
  }

  return (
    <AlertDialog onOpenChange={setDeleteOpen} open={deleteOpen}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={`${application.name} 更多操作`}
            className="size-7 text-muted-foreground"
            size="icon"
            type="button"
            variant="ghost"
          >
            <EllipsisIcon className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuLabel className="font-semibold">
            更多操作
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onEdit}>编辑</DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setDeleteOpen(true)}
            variant="destructive"
          >
            删除
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认删除应用配置？</AlertDialogTitle>
          <AlertDialogDescription>
            确定要删除 {application.name} 吗？这只会移除平台中的应用配置入口和
            Webhook token，不会卸载已部署的 Kubernetes 资源。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction onClick={submitDelete}>确认删除</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
