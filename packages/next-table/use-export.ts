"use client";

import type { ExportRequestBody, XlsxColumn } from "@repo/lib/xlsx";
import { extractProgressFromChunk } from "@repo/lib/xlsx";
import { useCallback, useState } from "react";
import { toast } from "sonner";

type UAFlags = {
  isMobile: boolean;
  isAndroid: boolean;
  isIOS: boolean;
  isWeChat: boolean;
};

function getUAFlags(userAgent?: string): UAFlags {
  const ua = (userAgent ?? "").toLowerCase();

  const isAndroid = ua.includes("android");
  const isIPhone = ua.includes("iphone");
  const isIPod = ua.includes("ipod");
  const isIEMobile = ua.includes("iemobile") || ua.includes("windows phone");
  const isOperaMini = ua.includes("opera mini");
  const isWeChat = ua.includes("micromessenger");

  const isIPad =
    ua.includes("ipad") || (ua.includes("macintosh") && ua.includes("mobile"));

  const hasTouch =
    typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) > 1;

  const isIOS =
    isIPhone || isIPod || isIPad || (ua.includes("macintosh") && hasTouch);

  const isMobile =
    isAndroid || isIOS || isIEMobile || isOperaMini || ua.includes("mobile");

  return { isMobile, isAndroid, isIOS, isWeChat };
}

/**
 * 创建可写流：优先 File System Access API，回退 StreamSaver
 *
 * - showSaveFilePicker（Chrome/Edge/Opera）：原生 API，无需 Service Worker
 * - StreamSaver（Firefox/Safari）：通过 SW 拦截实现流式下载
 */
async function createWritable(
  filename: string
): Promise<WritableStream | WritableStreamDefaultWriter> {
  // File System Access API
  if (typeof window !== "undefined" && "showSaveFilePicker" in window) {
    // biome-ignore lint/suspicious/noExplicitAny: File System Access API not in lib.dom.d.ts
    const handle = await (window as any).showSaveFilePicker({
      suggestedName: filename,
      types: [
        {
          description: "Excel",
          accept: {
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
              [".xlsx"],
          },
        },
      ],
    });
    return handle.createWritable();
  }

  // Fallback: StreamSaver
  const streamSaver = (await import("streamsaver")).default;
  const fileStream = streamSaver.createWriteStream(filename);
  return fileStream.getWriter();
}

export type UseExportOptions = {
  /** 数据量 */
  totalRows: number;
  /** 列头配置 */
  headers: XlsxColumn[][];
  /** API endpoint（不传则需要配合 usePathname 使用，但这里强制要求传入） */
  apiEndpoint: string;
  /** 查询条件 */
  query?: Record<string, unknown>;
};

export type UseExportReturn = {
  /** 对话框打开状态 */
  open: boolean;
  /** 对话框状态变化回调 */
  onOpenChange: (open: boolean) => void;
  /** 是否正在导出 */
  loading: boolean;
  /** 导出进度 0-100 */
  progress: number;
  /** 错误信息 */
  error: string | null;
  /** 总行数 */
  totalRows: number;
  /** 执行导出 */
  handleExport: (filename: string) => Promise<void>;
};

/**
 * 通用导出 Hook（StreamSaver 流式写磁盘 + 移动端 iframe 回退）
 *
 * 可独立使用（非 Table 场景），也可通过 `useDataTableExport` 间接使用。
 *
 * @example
 * ```typescript
 * const exporter = useExport({
 *   totalRows: 1000,
 *   headers: [columns],
 *   apiEndpoint: '/some-export-api',
 *   query: { status: 'ACTIVE' },
 * });
 *
 * <DataTableExporter {...exporter} filename="数据导出" />
 * ```
 */
export function useExport(options: UseExportOptions): UseExportReturn {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const { totalRows, headers, apiEndpoint, query } = options;

  const handleDownload = useCallback(
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: streaming download + mobile fallback requires branching
    async (downloadFilename: string, body: ExportRequestBody) => {
      try {
        setLoading(true);
        setError(null);
        setProgress(0);

        const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
        const { isMobile: isMobileUA } = getUAFlags(ua);

        // 移动端：POST prepare=1 获取 token → GET download=1&token=… 触发浏览器原生下载
        if (isMobileUA) {
          setProgress(30);

          const prepareResp = await fetch(`${apiEndpoint}?prepare=1`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...body,
              filename: downloadFilename,
            }),
          });

          if (!prepareResp.ok) {
            throw new Error(`Export prepare failed: ${prepareResp.statusText}`);
          }

          const { token } = (await prepareResp.json()) as { token: string };
          if (!token) {
            throw new Error("Export prepare failed: missing token");
          }

          const downloadUrl = `${apiEndpoint}?download=1&token=${encodeURIComponent(token)}`;

          const iframeName = "__export_download_iframe__";
          let iframe = document.querySelector<HTMLIFrameElement>(
            `iframe[name="${iframeName}"]`
          );
          if (!iframe) {
            iframe = document.createElement("iframe");
            iframe.name = iframeName;
            iframe.style.display = "none";
            document.body.appendChild(iframe);
          }
          iframe.src = downloadUrl;

          setProgress(100);
          return;
        }

        // 桌面端：流式写磁盘
        const response = await fetch(apiEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          throw new Error(`导出失败: ${response.statusText}`);
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error("Response body is not readable");
        }

        // 优先 File System Access API（Chrome/Edge），回退 StreamSaver（Firefox/Safari）
        const writable = await createWritable(downloadFilename);
        const writer =
          writable instanceof WritableStream ? writable.getWriter() : writable;

        try {
          while (true) {
            const { done, value } = await reader.read();

            if (done) {
              break;
            }

            const { cleanData, progress: streamProgress } =
              extractProgressFromChunk(value);

            if (streamProgress !== null) {
              setProgress(streamProgress);
            }

            if (cleanData.length > 0) {
              await writer.write(cleanData);
            }
          }
        } finally {
          await writer.close();
        }

        setProgress(100);
      } catch (err) {
        setError(err instanceof Error ? err.message : "导出失败");
      } finally {
        setLoading(false);
      }
    },
    [apiEndpoint]
  );

  const handleExport = useCallback(
    async (filename: string) => {
      try {
        const downloadFilename = `${filename}.xlsx`;
        await handleDownload(downloadFilename, {
          header: headers,
          query,
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "导出失败");
      }
    },
    [handleDownload, query, headers]
  );

  const handleOpenChange = useCallback(
    (newOpen: boolean) => {
      if (!(newOpen || loading)) {
        setProgress(0);
        setError(null);
      }
      setOpen(newOpen);
    },
    [loading]
  );

  return {
    open,
    onOpenChange: handleOpenChange,
    loading,
    progress,
    error,
    totalRows,
    handleExport,
  };
}
