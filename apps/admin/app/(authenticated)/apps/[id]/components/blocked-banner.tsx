"use client";

import type { AppDetail } from "@repo/services/deploy";
import { Button, toast } from "@repo/ui";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { formatTime } from "@/features/apps";
import {
  allowAppRepositoryAction,
  dismissBlockedDeployAction,
} from "@/features/apps/action";

const SHORT_SHA = 7;

/**
 * 被拦下的部署：别的代码库的 CI 用同一个名称部署这个应用（或者应用还没绑定代码库）。
 * 由用户决定改绑还是忽略（docs/plans/2026-12-07-ci-deploy-ui-apps.md 第 2 节）。
 */
export function BlockedBanner({ app }: { app: AppDetail }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const blocked = app.blocked;
  if (!blocked) {
    return null;
  }

  const run = (
    action: () => ReturnType<typeof allowAppRepositoryAction>,
    done: string
  ) =>
    startTransition(async () => {
      const result = await action();
      if (result.success) {
        toast.success(done);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  return (
    <div className="mt-4 rounded-[10px] border border-amber-300 bg-amber-50 px-4 py-3 text-sm dark:border-amber-700 dark:bg-amber-950/40">
      <div className="font-medium text-amber-900 dark:text-amber-200">
        有一次部署被拦下了
      </div>
      <div className="mt-1 text-amber-900/90 leading-relaxed dark:text-amber-100/80">
        {formatTime(blocked.at)}，
        <span className="font-mono">{blocked.repository}</span> 的 CI（
        {blocked.operator}）用这个名称部署
        {blocked.sha && (
          <>
            {" "}
            提交{" "}
            {blocked.runUrl ? (
              <a
                className="font-mono underline"
                href={blocked.runUrl}
                rel="noreferrer"
                target="_blank"
              >
                {blocked.sha.slice(0, SHORT_SHA)}
              </a>
            ) : (
              <span className="font-mono">
                {blocked.sha.slice(0, SHORT_SHA)}
              </span>
            )}
          </>
        )}
        ，但
        {app.repository ? (
          <>
            这个应用绑定的是 <span className="font-mono">{app.repository}</span>
          </>
        ) : (
          "这个应用是在界面上创建的，还没有绑定代码库"
        )}
        。允许之后，这个代码库的 CI 可以更新并部署它
        {app.repository && "，原来的代码库再部署会被拦下"}。
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          className="rounded-lg"
          disabled={pending}
          onClick={() =>
            run(
              () => allowAppRepositoryAction(app.id),
              `已允许 ${blocked.repository} 部署，重跑它的 workflow 即可`
            )
          }
          size="sm"
        >
          允许 {blocked.repository} 部署
        </Button>
        <Button
          className="rounded-lg"
          disabled={pending}
          onClick={() =>
            run(() => dismissBlockedDeployAction(app.id), "已忽略")
          }
          size="sm"
          variant="outline"
        >
          忽略
        </Button>
      </div>
    </div>
  );
}
