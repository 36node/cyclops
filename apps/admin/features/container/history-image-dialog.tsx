"use client";

import { ymdhms } from "@repo/lib/lang";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  toast,
  useControl,
} from "@repo/ui";
import { BookCopyIcon, CheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import { deleteTagsAction, listTagsAction } from "./action";
import type { Tag } from "./types";

const MAX_SHOW = 7;

type HistoryImagesProps = {
  projectName: string;
  repoName: string;
  readonly?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
};

type DeleteTagsActionResult = Awaited<ReturnType<typeof deleteTagsAction>>;

function tagKey(tag: Pick<Tag, "digest" | "name">) {
  return `${tag.digest}|${tag.name}`;
}

function getRepoShortName(repoName: string) {
  const [, ...segments] = repoName.split("/");
  return segments.length > 0 ? segments.join("/") : repoName;
}

export function HistoryImageDialog({
  projectName,
  repoName,
  readonly = false,
  open: controlledOpen,
  onOpenChange,
  children,
}: HistoryImagesProps) {
  const router = useRouter();
  const [open, setOpen] = useControl(false, controlledOpen, onOpenChange);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteStatus, setDeleteStatus] = useState<
    "idle" | "pending" | "success" | "error"
  >("idle");
  const [copied, setCopied] = useState<Tag | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    try {
      const repoShortName = getRepoShortName(repoName);
      const data = await listTagsAction(projectName, repoShortName, {
        page: 1,
      });
      setTags(data);
    } catch (error) {
      const message = error instanceof Error ? error.message : "未知错误";
      toast.error(`加载历史镜像失败：${message}`);
      setTags([]);
    } finally {
      setLoading(false);
    }
  }, [projectName, repoName]);

  function copyDigest(tag: Tag) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(tag.digest);
    } else {
      const container =
        document.querySelector('[role="dialog"]') ?? document.body;
      const el = document.createElement("textarea");
      el.value = tag.digest;
      el.style.position = "fixed";
      el.style.top = "0";
      el.style.left = "0";
      el.style.opacity = "0";
      el.style.pointerEvents = "none";
      container.appendChild(el);
      el.focus();
      el.setSelectionRange(0, el.value.length);
      document.execCommand("copy");
      container.removeChild(el);
    }
    setCopied(tag);
    setTimeout(() => setCopied(null), 1500);
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    refetch();
  }, [open, refetch]);

  useEffect(() => {
    if (!open) {
      setSelected(new Set());
      setDeleteStatus("idle");
    }
  }, [open]);

  function toggleSelected(tag: Tag) {
    const key = tagKey(tag);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  async function handleDeleteSuccess(result: DeleteTagsActionResult) {
    const cleanupErrorHint =
      result.untaggedCleanupErrors.length > 0
        ? `（${result.untaggedCleanupErrors.length} 个 untagged artifact 清理失败）`
        : "";

    if (result.repoDeleted) {
      if (cleanupErrorHint) {
        toast.warning(`镜像已删除${cleanupErrorHint}`);
      } else {
        toast.success("镜像已删除");
      }
      setDeleteStatus("success");
      setOpen(false);
      router.refresh();
      return;
    }

    if (result.repoDeleteError) {
      toast.warning(
        `版本已全部删除，但镜像清理失败：${result.repoDeleteError}${cleanupErrorHint}`
      );
      setDeleteStatus("error");
    } else if (cleanupErrorHint) {
      toast.warning(
        `已删除 ${result.succeeded.length} 个版本${cleanupErrorHint}`
      );
      setDeleteStatus("error");
    } else {
      toast.success(`已删除 ${result.succeeded.length} 个版本`);
      setDeleteStatus("success");
    }

    await refetch();
    setSelected(new Set());
    router.refresh();
  }

  async function handleDeletePartialSuccess(result: DeleteTagsActionResult) {
    toast.warning(
      `成功 ${result.succeeded.length} 条，失败 ${result.failed.length} 条`
    );
    setDeleteStatus("error");
    const succeededKeys = new Set(result.succeeded.map(tagKey));
    setSelected(
      (prev) => new Set([...prev].filter((key) => !succeededKeys.has(key)))
    );
    await refetch();
    router.refresh();
  }

  async function handleDelete() {
    const items = tags
      .filter((tag) => selected.has(tagKey(tag)))
      .map((tag) => ({ digest: tag.digest, name: tag.name }));

    if (items.length === 0) {
      return;
    }

    setDeleteStatus("pending");

    try {
      const repoShortName = getRepoShortName(repoName);
      const result = await deleteTagsAction(projectName, repoShortName, items);

      if (result.failed.length === 0) {
        await handleDeleteSuccess(result);
      } else if (result.succeeded.length === 0) {
        toast.error(`删除失败：${result.failed[0]?.error ?? "未知错误"}`);
        setDeleteStatus("error");
      } else {
        await handleDeletePartialSuccess(result);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "未知错误";
      toast.error(`删除失败：${message}`);
      setDeleteStatus("error");
    } finally {
      setDeleteStatus((prev) => (prev === "pending" ? "idle" : prev));
    }
  }

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>查看历史镜像</DialogTitle>
          <DialogDescription>
            {`${repoName}，删除当前 playbook 脚本引用的版本存在部署风险；所有版本删除后镜像也会被删除`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col space-y-1">
          {loading && (
            <p className="py-4 text-center text-muted-foreground text-sm">
              加载中…
            </p>
          )}
          {!loading && tags.length === 0 && (
            <p className="py-4 text-center text-muted-foreground text-sm">
              暂无数据
            </p>
          )}
          {tags.slice(0, MAX_SHOW).map((tag) => (
            <div
              className="flex items-center justify-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-muted/50"
              key={tag.name}
            >
              {!readonly && (
                <Checkbox
                  checked={selected.has(tagKey(tag))}
                  disabled={deleteStatus === "pending"}
                  onCheckedChange={() => toggleSelected(tag)}
                />
              )}
              <span className="w-32 truncate" title={tag.name}>
                {tag.name}
              </span>
              <span className="font-light text-[12px]">
                {ymdhms(new Date(tag.updatedAt))}
              </span>
              <button
                className="ml-auto flex items-center gap-1 font-mono text-foreground transition-colors"
                disabled={deleteStatus === "pending"}
                onClick={() => copyDigest(tag)}
                title={tag.digest}
                type="button"
              >
                <span>{tag.digest?.split(":")?.[1]?.slice(0, 7)}</span>
                {copied?.name === tag.name ? (
                  <CheckIcon className="size-3.5 text-green-500" />
                ) : (
                  <BookCopyIcon className="size-3.5" />
                )}
              </button>
              <span>{tag.refCount}</span>
            </div>
          ))}
        </div>

        <DialogFooter className="mt-2">
          <Button
            disabled={deleteStatus === "pending"}
            onClick={() => setOpen(false)}
            variant="outline"
          >
            {readonly ? "关 闭" : "取 消"}
          </Button>
          {!readonly && (
            <Button
              disabled={selected.size === 0 || deleteStatus === "pending"}
              onClick={handleDelete}
              variant="destructive"
            >
              {deleteStatus === "pending" ? "删除中..." : "删除"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
