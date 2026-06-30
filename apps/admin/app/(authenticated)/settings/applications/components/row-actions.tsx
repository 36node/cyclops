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
  toast,
} from "@repo/ui";
import { EllipsisIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import type { ApplicationConfig } from "@/features/application";
import { deleteApplicationConfigAction } from "../action";

type ApplicationConfigRowActionsProps = {
  application: ApplicationConfig;
  onEdit: () => void;
};

export function ApplicationConfigRowActions({
  application,
  onEdit,
}: ApplicationConfigRowActionsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [deleteOpen, setDeleteOpen] = useState(false);

  function submitDelete() {
    startTransition(async () => {
      const result = await deleteApplicationConfigAction({
        id: application.id,
      });
      if (result.success) {
        toast.success("应用配置已删除");
        setDeleteOpen(false);
        router.refresh();
        return;
      }

      toast.error(`删除失败：${result.error.message}`);
    });
  }

  return (
    <AlertDialog onOpenChange={setDeleteOpen} open={deleteOpen}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={`${application.name} 更多操作`}
            className="size-7 text-muted-foreground"
            disabled={isPending}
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
          <DropdownMenuItem disabled={isPending} onClick={onEdit}>
            编辑
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={isPending}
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
          <AlertDialogCancel disabled={isPending}>取消</AlertDialogCancel>
          <AlertDialogAction disabled={isPending} onClick={submitDelete}>
            {isPending ? "删除中..." : "确认删除"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
