"use client";

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@repo/ui/components/shadcn/alert";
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
import {
  AlertTriangleIcon,
  CircleAlertIcon,
  RocketIcon,
  UploadIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useRef, useState } from "react";

import type {
  ImportResult,
  UseDataTableImportReturn,
} from "./use-data-table-import";

const MAX_VISIBLE_DETAILS = 5;

function ErrorDetails({ details }: { details: Array<{ message: string }> }) {
  const visible = details.slice(0, MAX_VISIBLE_DETAILS);
  const remaining = details.length - visible.length;

  return (
    <AlertDescription>
      <div className="max-h-48 w-full space-y-1 overflow-y-auto">
        {visible.map((detail) => (
          <div key={detail.message}>{detail.message}</div>
        ))}
        {remaining > 0 && <div>…还有 {remaining} 条错误</div>}
      </div>
    </AlertDescription>
  );
}

function ImportResultAlert({
  result,
  filename,
}: {
  result: ImportResult;
  filename?: string;
}) {
  if (result.partial) {
    return (
      <Alert className="border-amber-500 text-amber-700 dark:text-amber-400">
        <CircleAlertIcon className="h-4 w-4 text-amber-500" />
        <AlertTitle className="line-clamp-none">{result.message}</AlertTitle>
        {result.error?.details && result.error.details.length > 0 && (
          <ErrorDetails details={result.error.details} />
        )}
      </Alert>
    );
  }

  if (result.error) {
    return (
      <Alert className="border-destructive" variant="destructive">
        <AlertTriangleIcon className="h-4 w-4" />
        <AlertTitle className="line-clamp-none">
          {result.error.message || "导入错误！"}
        </AlertTitle>
        {result.error.details && result.error.details.length > 0 && (
          <ErrorDetails details={result.error.details} />
        )}
      </Alert>
    );
  }

  if (result.success) {
    return (
      <Alert className="border-border">
        <RocketIcon className="h-4 w-4" />
        <AlertTitle className="line-clamp-none">导入成功！</AlertTitle>
        <AlertDescription>
          {filename}
          {result.data?.count !== undefined &&
            `，共导入 ${result.data.count} 条数据`}
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}

export type DataTableImporterProps = UseDataTableImportReturn & {
  title?: string;
  children?: ReactNode;
  onStartImport?: () => Record<string, string> | false;
};

export function DataTableImporter({
  open,
  onOpenChange,
  loading,
  result,
  handleImport,
  handleDownloadTemplate,
  cancelImport,
  reset,
  isSuccess,
  isError,
  isPartial,
  title = "导入数据",
  children,
  onStartImport,
}: DataTableImporterProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();

  const handleClose = () => {
    if (loading) {
      cancelImport();
    }
    reset();
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setSelectedFile(null);
    setFileError(undefined);
    onOpenChange(false);
  };

  const handleUploadClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    fileInputRef.current?.click();
  };

  const ACCEPTED_EXTENSIONS = [".xlsx", ".xls"];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }

    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setFileError("请选择 Excel 文件（.xlsx 或 .xls）");
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    setFileError(undefined);
    setSelectedFile(file);
    if (isError() || isSuccess() || isPartial()) {
      reset();
    }
  };

  const handleStartImport = async () => {
    if (!selectedFile) {
      return;
    }

    let extraData: Record<string, string> | undefined;
    if (onStartImport) {
      const validation = onStartImport();
      if (validation === false) {
        return;
      }
      extraData = validation;
    }

    await handleImport(selectedFile, extraData);
  };

  const handleDownloadClick = async () => {
    await handleDownloadTemplate(`${title}模板`);
  };

  const isDone = isSuccess() || isPartial();

  return (
    <Dialog onOpenChange={handleClose} open={open}>
      <DialogContent
        className="sm:max-w-md"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="mb-4 gap-1.5">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            请上传 Excel 格式文件，
            <Button
              className="h-auto p-0 no-underline hover:no-underline"
              onClick={handleDownloadClick}
              variant="link"
            >
              下载文件模板
            </Button>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <input
              accept=".xlsx,.xls"
              className="hidden"
              disabled={loading}
              onChange={handleFileChange}
              ref={fileInputRef}
              type="file"
            />
            <Button
              className="h-9"
              disabled={loading}
              onClick={handleUploadClick}
              variant="outline"
            >
              <UploadIcon className="mr-2 h-4 w-4" />
              {selectedFile ? "重新选择" : "选择文件"}
            </Button>
            {selectedFile && (
              <span className="break-all text-muted-foreground text-sm">
                {selectedFile.name}
              </span>
            )}
          </div>
          {fileError && (
            <p className="font-medium text-destructive text-sm">{fileError}</p>
          )}

          {children}

          {result && (
            <div className="flex-col gap-1">
              <div className="flex items-center justify-between">
                <div className="text-muted-foreground text-sm">
                  {result.message || "正在处理..."}
                </div>
                <div className="text-muted-foreground text-sm">
                  {result.progress}%
                </div>
              </div>
              <Progress className="h-4" value={result.progress} />
            </div>
          )}

          {result && (result.error || result.success || result.partial) && (
            <ImportResultAlert filename={selectedFile?.name} result={result} />
          )}
        </div>

        <DialogFooter className="mt-4 gap-4">
          <Button onClick={handleClose} type="button" variant="secondary">
            取 消
          </Button>
          <Button
            disabled={!selectedFile || loading || isError() || isDone}
            onClick={handleStartImport}
            type="button"
          >
            {loading ? "导入中..." : "导 入"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
