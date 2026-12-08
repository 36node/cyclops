import { listUsableNamespaces, listUserTokens } from "@repo/services/deploy";
import type { Metadata } from "next";

import { PAGE_WIDE } from "@/components/design/styles";
import { requireViewer } from "@/lib/viewer";
import { TokensBoard } from "./tokens-board";

export const metadata: Metadata = { title: "运维管理系统 - 访问令牌" };

export const dynamic = "force-dynamic";

export default async function TokensPage() {
  const viewer = await requireViewer();
  const [tokens, namespaces] = await Promise.all([
    listUserTokens(viewer),
    listUsableNamespaces(viewer),
  ]);
  return (
    <div className={PAGE_WIDE}>
      <TokensBoard
        namespaces={namespaces.map(
          (item) => `${item.environmentId}/${item.name}`
        )}
        tokens={tokens}
        username={viewer.username}
      />
    </div>
  );
}
