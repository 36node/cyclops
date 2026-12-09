import {
  listUsableNamespaces,
  listUsablePatterns,
  type UsableNamespace,
} from "@repo/services/deploy";
import type { Metadata } from "next";

import { PAGE_TITLE, PAGE_WIDE } from "@/components/design/styles";
import { requireViewer } from "@/lib/viewer";
import { SecretsBoard } from "./secrets-board";

export const metadata: Metadata = { title: "运维管理系统 - 凭证与 Secrets" };

export const dynamic = "force-dynamic";

type SecretsPageProps = {
  searchParams: Promise<{ scope?: string; tab?: string }>;
};

export default async function SecretsPage({ searchParams }: SecretsPageProps) {
  const [viewer, params] = await Promise.all([requireViewer(), searchParams]);
  const [usable, patterns] = await Promise.all([
    listUsableNamespaces(viewer),
    listUsablePatterns(viewer),
  ]);
  // 模式的模板也在这里录（ADR-0011）：名字写成「前缀*」，排在同一个集群的命名空间后面
  const templates: UsableNamespace[] = patterns.map((item) => ({
    environmentId: item.environmentId,
    name: item.pattern,
    kind: "shared",
    pattern: null,
    online: item.online,
  }));
  const namespaces = [...usable, ...templates].sort((a, b) =>
    a.environmentId.localeCompare(b.environmentId)
  );
  const keys = namespaces.map((item) => `${item.environmentId}/${item.name}`);
  const initialScope =
    params.scope && keys.includes(params.scope)
      ? params.scope
      : (keys[0] ?? "");

  return (
    <div className={PAGE_WIDE}>
      {namespaces.length === 0 ? (
        <>
          <h1 className={PAGE_TITLE}>凭证与 Secrets</h1>
          <div className="mt-5 rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
            还没有可用的集群。
          </div>
        </>
      ) : (
        <SecretsBoard
          initialScope={initialScope}
          initialTab={params.tab === "shared" ? "shared" : "registry"}
          namespaces={namespaces}
        />
      )}
    </div>
  );
}
