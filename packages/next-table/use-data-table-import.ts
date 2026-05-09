"use client";

import type { ImportProgressEvent, XlsxColumn } from "@repo/lib/xlsx";
import type { Table } from "@tanstack/react-table";
import { usePathname } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";

import { getTableHeader } from "./utils";

/**
 * 导入结果
 */
export type ImportResult = {
  /** 导入进度 0-100 */
  progress?: number;
  /** 进度消息 */
  message?: string;
  /** 错误信息 */
  error?: {
    message: string;
    details?: Array<{ message: string }>;
  };
  /** 是否成功（全部成功） */
  success?: boolean;
  /** 是否部分成功（有成功也有失败） */
  partial?: boolean;
  /** 成功数据 */
  data?: { count: number; failed?: number };
};

export type UseDataTableImportOptions<TData> = {
  /** 表格实例 */
  table: Table<TData>;
  /** 导入 API 路径（可选，默认 `${pathname}/import`） */
  apiEndpoint?: string;
  /** 自定义导入模板表头（可选，默认从 table 提取） */
  header?: XlsxColumn[][];
  /** 导入成功回调 */
  onSuccess?: () => void;
};

export type UseDataTableImportReturn = {
  /** 对话框打开状态 */
  open: boolean;
  /** 对话框状态变化回调 */
  onOpenChange: (open: boolean) => void;
  /** 是否正在导入 */
  loading: boolean;
  /** 导入结果 */
  result: ImportResult | undefined;
  /** 执行导入（extraData 会作为额外 FormData 字段发送到服务端） */
  handleImport: (
    file: File,
    extraData?: Record<string, string>
  ) => Promise<void>;
  /** 下载模板 */
  handleDownloadTemplate: (filename: string) => Promise<void>;
  /** 取消导入 */
  cancelImport: () => void;
  /** 重置状态 */
  reset: () => void;
  /** 是否全部成功 */
  isSuccess: () => boolean;
  /** 是否全部失败（abort 或无数据成功） */
  isError: () => boolean;
  /** 是否部分成功（skip 模式下有成功也有失败） */
  isPartial: () => boolean;
  /** 是否已导入过数据（包括部分导入） */
  hasImported: () => boolean;
};

/**
 * 数据表格导入 Hook（服务端处理模式）
 *
 * 文件上传到服务端，SSE 流式返回进度。
 *
 * @example
 * ```tsx
 * const importer = useDataTableImport({
 *   table,
 *   onSuccess: () => router.refresh(),
 * });
 *
 * <DataTableImporter title="导入数据" {...importer} />
 * ```
 */
export function useDataTableImport<TData>(
  options: UseDataTableImportOptions<TData>
): UseDataTableImportReturn {
  const pathname = usePathname();
  const { table, apiEndpoint, onSuccess, header: customHeader } = options;
  const importUrl = apiEndpoint || `${pathname}/import`;

  const [open, setOpen] = useState(false);

  const header: XlsxColumn[][] = useMemo(
    () => customHeader ?? getTableHeader(table, { forImport: true }),
    [customHeader, table]
  );

  const abortControllerRef = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | undefined>(undefined);

  const handleResult = useCallback((newResult: ImportResult | undefined) => {
    if (newResult === undefined) {
      setResult(undefined);
    } else {
      setResult((old) => ({ ...old, ...newResult }));
    }
  }, []);

  const isSuccess = useCallback(() => result?.success === true, [result]);

  const isError = useCallback(() => result?.error !== undefined, [result]);

  const isPartial = useCallback(() => result?.partial === true, [result]);

  const hasImported = useCallback(
    () => Boolean(result?.progress || result?.success || result?.partial),
    [result]
  );

  const reset = useCallback(() => {
    setLoading(false);
    handleResult(undefined);
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, [handleResult]);

  const handleOpenChange = useCallback(
    (newOpen: boolean) => {
      if (!(newOpen || loading)) {
        if (hasImported()) {
          onSuccess?.();
        }
        reset();
      }
      setOpen(newOpen);
    },
    [loading, hasImported, onSuccess, reset]
  );

  const cancelImport = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
  }, []);

  const handleDownloadTemplate = useCallback(
    async (filename: string) => {
      try {
        const formData = new FormData();
        formData.append("header", JSON.stringify(header));

        const response = await fetch(importUrl, {
          method: "POST",
          body: formData,
        });

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = downloadUrl;
        a.download = `${filename}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(downloadUrl);
      } catch (error) {
        console.error("Failed to download template:", error);
      }
    },
    [importUrl, header]
  );

  const handleImport = useCallback(
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: SSE stream parsing requires sequential branching
    async (file: File, extraData?: Record<string, string>) => {
      setLoading(true);
      handleResult(undefined);

      abortControllerRef.current = new AbortController();

      try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("header", JSON.stringify(header));

        if (extraData) {
          for (const [key, value] of Object.entries(extraData)) {
            formData.append(key, value);
          }
        }

        const response = await fetch(importUrl, {
          method: "POST",
          body: formData,
          signal: abortControllerRef.current.signal,
        });

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const reader = response.body?.getReader();
        const decoder = new TextDecoder();

        if (!reader) {
          throw new Error("无法读取响应流");
        }

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }

          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split("\n").filter((line) => line.trim());

          for (const line of lines) {
            try {
              const event = JSON.parse(line) as ImportProgressEvent;

              if (event.type === "info") {
                handleResult({
                  progress: event.progress || 0,
                  message: event.message || "",
                });
              } else if (event.type === "success") {
                setLoading(false);
                handleResult({
                  progress: 100,
                  message: event.message || "导入成功",
                  success: true,
                  data: event.data,
                });
              } else if (event.type === "partial") {
                setLoading(false);
                handleResult({
                  progress: 100,
                  message: event.message || "部分导入成功",
                  partial: true,
                  data: event.data,
                  error: event.details?.length
                    ? {
                        message: `${event.details.length} 条数据导入失败`,
                        details: event.details,
                      }
                    : undefined,
                });
              } else if (event.type === "error") {
                setLoading(false);
                handleResult({
                  error: {
                    message: event.message || "导入失败",
                    details: event.details,
                  },
                });
              }
            } catch {
              // ignore unparseable lines
            }
          }
        }
      } catch (error: unknown) {
        if ((error as Error).name === "AbortError") {
          return;
        }

        setLoading(false);
        handleResult({
          progress: 0,
          message: error instanceof Error ? error.message : "文件上传失败",
          error: {
            message: error instanceof Error ? error.message : "文件上传失败",
          },
        });
      }
    },
    [importUrl, header, handleResult]
  );

  return {
    open,
    onOpenChange: handleOpenChange,
    loading,
    result,
    handleImport,
    handleDownloadTemplate,
    cancelImport,
    reset,
    isSuccess,
    isError,
    isPartial,
    hasImported,
  };
}
