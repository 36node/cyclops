import { listAccountRegistry } from "@repo/services/deploy";
import type { Metadata } from "next";

import { PAGE_WIDE } from "@/components/design/styles";
import { requireViewer } from "@/lib/viewer";
import { RegistryBoard } from "./registry-board";

export const metadata: Metadata = { title: "仓库凭证" };
export const dynamic = "force-dynamic";

export default async function SecretsPage() {
  const viewer = await requireViewer();
  const credentials = await listAccountRegistry(viewer);
  return (
    <div className={PAGE_WIDE}>
      <RegistryBoard credentials={credentials} username={viewer.username} />
    </div>
  );
}
