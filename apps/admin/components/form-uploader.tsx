"use client";

import { cn } from "@repo/ui";
import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const ALLOWED_EXT = new Set([".tar", ".gz", ".tgz"]);
const SIZE_RE = /^(\d+(?:\.\d+)?)\s*(kb|mb|gb|b)?$/;
const SIZE_UNITS: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
};

function parseSize(s: string): number | null {
  const m = s.toLowerCase().match(SIZE_RE);
  if (!m) {
    return null;
  }
  return Math.floor(Number(m[1]) * (SIZE_UNITS[m[2] ?? "b"] ?? 1));
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  }
  if (bytes >= 1024 ** 2) {
    return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${bytes} B`;
}

function validateFile(file: File, maxSize: string | undefined): string | null {
  const ext = file.name.includes(".")
    ? file.name.substring(file.name.lastIndexOf("."))
    : "";
  if (!ALLOWED_EXT.has(ext)) {
    return `不支持的文件类型: ${ext}`;
  }
  if (maxSize) {
    const limit = parseSize(maxSize);
    if (limit !== null && file.size > limit) {
      return `文件大小不能超过 ${formatBytes(limit)}`;
    }
  }
  return null;
}

export type FormUploaderProps = {
  /** 与 FormControl 的 name 一致，仅作占位，实际值通过 value/onChange 流转 */
  name?: string;
  /** FormControl 注入的当前值（服务端返回的 UUID 文件名） */
  value?: string;
  /** FormControl 注入的变更回调 */
  onChange?: (value: string) => void;
  /** 文件类型限制，透传给 <input accept>，默认 .tar,.tar.gz,.tgz */
  accept?: string;
  disabled?: boolean;
  /** 上传文件大小上限（bytes） */
  maxSize?: string;
  /** 上传状态变化时的回调，可用于外部组件感知上传中状态 */
  onUploadingChange?: (uploading: boolean) => void;
};

/**
 * 用于表单内文件上传的简单组件。
 * - 外观为类 disabled input，点击触发文件选择
 * - 上传成功后在下方显示原始文件名 + 删除按钮
 * - value 为服务端返回的 UUID 文件名（字符串），onChange 更新表单值
 */
export function FormUploader({
  value,
  onChange,
  accept = ".tar,.tar.gz,.tgz",
  disabled,
  maxSize = "100mb",
  onUploadingChange,
}: FormUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    onUploadingChange?.(uploading);
  }, [uploading, onUploadingChange]);

  const hasFile = !!value && !!displayName;

  const handleClick = () => {
    if (disabled || uploading || hasFile) {
      return;
    }
    inputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }

    // 客户端校验
    const validationError = validateFile(file, maxSize);
    if (validationError) {
      setError(validationError);
      e.target.value = "";
      return;
    }

    // 重置 input，允许再次选同一文件
    e.target.value = "";
    setError(undefined);
    setUploading(true);
    try {
      const response = await fetch("/api/upload", {
        method: "POST",
        body: file,
        headers: { "x-filename": file.name },
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error ?? "上传失败");
      }
      const { fileName } = await response.json();
      setDisplayName(file.name);
      onChange?.(fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = () => {
    setDisplayName("");
    setError(undefined);
    onChange?.("");
  };

  return (
    <div className="flex flex-col gap-1.5">
      <button
        className={cn(
          "flex h-9 w-full select-none items-center rounded-md border border-input bg-transparent px-3 text-muted-foreground text-sm shadow-xs",
          hasFile || uploading || disabled
            ? "cursor-not-allowed bg-muted opacity-50"
            : "cursor-pointer hover:bg-accent"
        )}
        disabled={hasFile || uploading || disabled}
        onClick={handleClick}
        type="button"
      >
        {uploading ? "上传中..." : "选择文件..."}
      </button>

      <input
        accept={accept}
        className="hidden"
        onChange={handleFileChange}
        ref={inputRef}
        type="file"
      />

      {/* 已上传文件行 */}
      {hasFile && (
        <div className="flex items-center gap-1 px-1 text-sm">
          <span className="truncate text-foreground">{displayName}</span>
          <button
            className="shrink-0 text-destructive hover:text-destructive/80"
            onClick={handleRemove}
            type="button"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 上传错误提示 */}
      {error && <p className="text-destructive text-xs">{error}</p>}
    </div>
  );
}
