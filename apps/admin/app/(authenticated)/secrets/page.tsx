import { listApps, listUsableNamespaces } from "@repo/services/deploy";
import { Badge } from "@repo/ui";
import type { Metadata } from "next";
import Link from "next/link";

import { requireViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "运维管理系统 - 凭证与 Secrets" };

export const dynamic = "force-dynamic";

export default async function SecretsPage() {
  const viewer = await requireViewer();
  const [namespaces, apps] = await Promise.all([
    listUsableNamespaces(viewer),
    listApps(viewer),
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-semibold text-xl leading-8">凭证与 Secrets</h1>
      <p className="mt-1 text-muted-foreground text-sm">
        按「集群 /
        命名空间」列出。值都用集群公钥加密后直接写进集群，这里不保存也看不到值。
      </p>
      <div className="mt-5 space-y-4">
        {namespaces.map((namespace) => {
          const own = apps.filter(
            (app) =>
              app.environmentId === namespace.environmentId &&
              app.namespace === namespace.name
          );
          return (
            <section
              className="rounded-lg border"
              key={`${namespace.environmentId}/${namespace.name}`}
            >
              <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
                <span className="font-mono font-semibold">
                  {namespace.environmentId} / {namespace.name}
                </span>
                <Badge variant="secondary">
                  {namespace.kind === "personal" ? "个人" : "共享"}
                </Badge>
                {!namespace.online && (
                  <Badge variant="destructive">agent 离线</Badge>
                )}
              </div>
              <div className="divide-y">
                {own.map((app) => {
                  const names = app.live?.secretNames ?? [];
                  return (
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                      key={app.id}
                    >
                      <div className="min-w-0">
                        <div className="font-medium">
                          {app.name}{" "}
                          <span className="font-mono text-muted-foreground text-xs">
                            {app.release}-cyclops-secrets
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {names.length === 0 ? (
                            <span className="text-muted-foreground text-sm">
                              还没有 Secret
                            </span>
                          ) : (
                            names.map((name) => (
                              <Badge
                                className="font-mono"
                                key={name}
                                variant="outline"
                              >
                                {name}
                              </Badge>
                            ))
                          )}
                        </div>
                      </div>
                      <Link
                        className="text-sm underline"
                        href={`/apps/${app.id}?tab=config`}
                      >
                        管理
                      </Link>
                    </div>
                  );
                })}
                {own.length === 0 && (
                  <div className="px-5 py-6 text-muted-foreground text-sm">
                    这个命名空间里还没有应用。
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {namespaces.length === 0 && (
        <div className="mt-5 rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
          还没有可用的集群。
        </div>
      )}
      <p className="mt-4 text-muted-foreground text-sm">
        现在能管的是每个应用自己的 Secrets。命名空间里多个应用共用的共享
        Secrets，以及拉取私有 chart
        用的仓库凭证，还没有做；私有仓库的凭证目前由平台运维配置在集群的 agent
        上。
      </p>
    </div>
  );
}
