"use client";

import { Button } from "@repo/ui/components/shadcn/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/components/shadcn/dialog";
import { Progress } from "@repo/ui/components/shadcn/progress";
import { CheckIcon, CircleCheck, Loader2 } from "lucide-react";
import { useTheme } from "next-themes";

import type { UseDataTableExportReturn } from "./use-data-table-export";

export type DataTableExporterProps = UseDataTableExportReturn & {
  filename?: string;
};

function getDescription(
  loading: boolean,
  isCompleted: boolean,
  totalRows: number
) {
  if (loading) {
    return "正在导出数据，请稍候...";
  }
  if (isCompleted) {
    return "导出完成！";
  }
  if (totalRows > 0) {
    return `即将导出 ${totalRows.toLocaleString()} 行数据`;
  }
  return "没有可导出的数据";
}

function getButtonLabel(loading: boolean, isCompleted: boolean) {
  if (loading) {
    return (
      <>
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        导出中...
      </>
    );
  }
  if (isCompleted) {
    return "完 成";
  }
  return "确 定";
}

export function DataTableExporter({
  open,
  onOpenChange,
  loading,
  progress,
  handleExport,
  totalRows,
  filename = "export",
}: DataTableExporterProps) {
  const { theme } = useTheme();

  const isCompleted = !loading && progress === 100;

  const handleClose = () => {
    if (!loading) {
      onOpenChange(false);
    }
  };

  const handleConfirm = () => {
    if (isCompleted) {
      handleClose();
    } else if (!loading) {
      handleExport(filename);
    }
  };

  return (
    <Dialog onOpenChange={handleClose} open={open}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>导出数据</DialogTitle>
          <DialogDescription>
            {getDescription(loading, isCompleted, totalRows)}
          </DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">导出进度</span>
                <span className="font-medium">{progress}%</span>
              </div>
              <Progress className="h-2" value={progress} />
            </div>
            <p className="text-center text-muted-foreground text-sm">
              正在生成 Excel 文件，请勿关闭此窗口...
            </p>
          </div>
        )}

        {isCompleted && (
          <div className="py-4 text-center">
            {theme === "light" ? (
              <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
                <CheckIcon className="h-6 w-6 text-green-600" />
              </div>
            ) : (
              <div className="relative mb-4 inline-flex size-12 items-center justify-center rounded-full bg-success">
                <CircleCheck
                  className="absolute size-14 text-background"
                  strokeWidth={1.5}
                />
              </div>
            )}
            <p className="text-muted-foreground text-sm">
              文件已成功下载到您的下载文件夹
            </p>
          </div>
        )}

        <DialogFooter className="gap-4">
          {!isCompleted && (
            <Button disabled={loading} onClick={handleClose} variant="outline">
              取 消
            </Button>
          )}
          <Button
            disabled={totalRows === 0 || (loading && !isCompleted)}
            onClick={handleConfirm}
          >
            {getButtonLabel(loading, isCompleted)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
