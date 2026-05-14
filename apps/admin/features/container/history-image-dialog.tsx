"use client";

import { ymdhms } from "@repo/lib/lang";
import type { Tag } from "@repo/services/container";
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
  useControl,
} from "@repo/ui";
import { BookCopyIcon, CheckIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { listTagsAction } from "./action";

const MAX_SHOW = 7;

type HistoryImagesProps = {
  projectName: string;
  repoName: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
};

export function HistoryImageDialog({
  projectName,
  repoName,
  open: controlledOpen,
  onOpenChange,
  children,
}: HistoryImagesProps) {
  const [open, setOpen] = useControl(false, controlledOpen, onOpenChange);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<Tag | null>(null);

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
    setLoading(true);
    // repoName为 A/B的格式，需要split后取最后一个元素
    const repoShortName = repoName.split("/").slice(1).join("/");
    listTagsAction(projectName, repoShortName, { page: 1 })
      .then((data) => setTags(data))
      .finally(() => setLoading(false));
  }, [open, projectName, repoName]);

  useEffect(() => {
    if (!open) {
      setChecked(new Set());
    }
  }, [open]);

  function toggleChecked(digest: string) {
    console.log("digest", digest);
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
              <Checkbox
                checked={checked.has(tag.digest)}
                onCheckedChange={() => toggleChecked(tag.digest)}
              />
              <span className="w-32 truncate" title={tag.name}>
                {tag.name}
              </span>
              <span className="font-light text-[12px]">
                {ymdhms(new Date(tag.updatedAt))}
              </span>
              <button
                className="ml-auto flex items-center gap-1 font-mono text-foreground transition-colors"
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
          <Button onClick={() => setOpen(false)} variant="outline">
            取 消
          </Button>
          <Button onClick={() => setOpen(false)}>删除</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
