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
  toast,
} from "@repo/ui";
import { BookCopyIcon, CheckIcon } from "lucide-react";
import { useEffect, useState } from "react";

import type { Repo, Tag } from "@/lib/fixtures";
import { buildRepoTags } from "@/lib/fixtures";

const MAX_SHOW = 7;
const MOCK_LOAD_DELAY_MS = 300;
const MOCK_DELETE_DELAY_MS = 600;

type HistoryImageDialogProps = {
  repo: Repo | null;
  open: boolean;
  readonly?: boolean;
  onOpenChange: (open: boolean) => void;
  /** 删除后同步表格行的版本列表；为空数组表示镜像被整体删除 */
  onTagsChange: (repoName: string, tagNames: string[]) => void;
};

function tagKey(tag: Pick<Tag, "digest" | "name">) {
  return `${tag.digest}|${tag.name}`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function HistoryImageDialog({
  repo,
  open,
  readonly = false,
  onOpenChange,
  onTagsChange,
}: HistoryImageDialogProps) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState<Tag | null>(null);

  // 打开时模拟加载历史版本
  useEffect(() => {
    if (!(open && repo)) {
      setSelected(new Set());
      setCopied(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setTags([]);
    const timer = setTimeout(() => {
      if (!cancelled) {
        setTags(buildRepoTags(repo));
        setLoading(false);
      }
    }, MOCK_LOAD_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, repo]);

  function copyDigest(tag: Tag) {
    navigator.clipboard?.writeText(tag.digest);
    setCopied(tag);
    setTimeout(() => setCopied(null), 1500);
  }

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

  async function handleDelete() {
    if (!repo || selected.size === 0) {
      return;
    }

    setDeleting(true);
    await sleep(MOCK_DELETE_DELAY_MS);
    setDeleting(false);

    const remaining = tags.filter((tag) => !selected.has(tagKey(tag)));
    const deletedCount = tags.length - remaining.length;

    if (remaining.length === 0) {
      toast.success("镜像已删除");
      onTagsChange(repo.name, []);
      onOpenChange(false);
      return;
    }

    toast.success(`已删除 ${deletedCount} 个版本`);
    setTags(remaining);
    setSelected(new Set());
    onTagsChange(
      repo.name,
      remaining.map((tag) => tag.name)
    );
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>查看历史镜像</DialogTitle>
          <DialogDescription>
            {`${repo?.name ?? ""}，删除当前 playbook 脚本引用的版本存在部署风险；所有版本删除后镜像也会被删除`}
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
          {!loading &&
            tags.slice(0, MAX_SHOW).map((tag) => (
              <div
                className="flex items-center justify-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-muted/50"
                key={tag.name}
              >
                {!readonly && (
                  <Checkbox
                    checked={selected.has(tagKey(tag))}
                    disabled={deleting}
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
                  disabled={deleting}
                  onClick={() => copyDigest(tag)}
                  title={tag.digest}
                  type="button"
                >
                  <span>{tag.digest.split(":")[1]?.slice(0, 7)}</span>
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
            disabled={deleting}
            onClick={() => onOpenChange(false)}
            variant="outline"
          >
            {readonly ? "关 闭" : "取 消"}
          </Button>
          {!readonly && (
            <Button
              disabled={selected.size === 0 || deleting}
              onClick={handleDelete}
              variant="destructive"
            >
              {deleting ? "删除中..." : "删除"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
