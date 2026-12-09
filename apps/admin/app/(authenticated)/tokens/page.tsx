import {
  listUsableNamespaces,
  listUsablePatterns,
  listUserTokens,
} from "@repo/services/deploy";
import type { Metadata } from "next";

import { PAGE_WIDE } from "@/components/design/styles";
import { requireViewer } from "@/lib/viewer";
import { TokensBoard } from "./tokens-board";

export const metadata: Metadata = { title: "运维管理系统 - 访问令牌" };

export const dynamic = "force-dynamic";

export default async function TokensPage() {
  const viewer = await requireViewer();
  const [tokens, namespaces, patterns] = await Promise.all([
    listUserTokens(viewer),
    listUsableNamespaces(viewer),
    listUsablePatterns(viewer),
  ]);
  // 派生的命名空间来来去去，勾它的模式（ADR-0011）
  const scopes = [
    ...namespaces
      .filter((item) => item.pattern === null)
      .map((item) => `${item.environmentId}/${item.name}`),
    ...patterns.map((item) => `${item.environmentId}/${item.pattern}`),
  ].sort();
  return (
    <div className={PAGE_WIDE}>
      <TokensBoard
        namespaces={scopes}
        tokens={tokens}
        username={viewer.username}
      />
    </div>
  );
}
