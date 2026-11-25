import { listEnvironments } from "@repo/services/deploy";
import { Badge } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import type { Metadata } from "next";

import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = {
  title: "运维管理系统 - 部署 - 环境",
};

export const dynamic = "force-dynamic";

const TYPE_LABELS = {
  helm: "Kubernetes（helm）",
  compose: "Docker（compose）",
};

function formatTime(value: string | null) {
  return value ? new Date(value).toLocaleString("zh-CN") : "—";
}

export default async function EnvironmentsPage() {
  const environments = await listEnvironments();

  return (
    <>
      <AutoRefresh intervalMs={10_000} />
      <PageHeader
        subTitle="每个环境对应一个 agent；agent 上线后自动出现在这里"
        title="环境"
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>环境</TableHead>
            <TableHead>类型</TableHead>
            <TableHead>agent 状态</TableHead>
            <TableHead>agent 版本</TableHead>
            <TableHead>最后心跳</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {environments.length === 0 && (
            <TableRow>
              <TableCell className="text-muted-foreground" colSpan={5}>
                还没有环境。在目标集群或主机上安装 agent 后会自动出现。
              </TableCell>
            </TableRow>
          )}
          {environments.map((environment) => (
            <TableRow key={environment.id}>
              <TableCell className="font-medium">{environment.id}</TableCell>
              <TableCell>{TYPE_LABELS[environment.type]}</TableCell>
              <TableCell>
                <Badge variant={environment.online ? "default" : "secondary"}>
                  {environment.online ? "在线" : "离线"}
                </Badge>
              </TableCell>
              <TableCell>{environment.agentVersion ?? "—"}</TableCell>
              <TableCell>{formatTime(environment.lastSeenAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
