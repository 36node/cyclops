import type { DeploymentTarget } from "@repo/services/deploy";
import { Badge } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import Link from "next/link";

import { describeState } from "../state";

type AppsMatrixProps = {
  clusters: { id: string; online: boolean }[];
  rows: DeploymentTarget[];
};

/** 一个应用在一个集群里的各个实例（一个 profile 一个） */
function ClusterCell({ targets }: { targets: DeploymentTarget[] }) {
  if (targets.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <ul className="space-y-1.5">
      {targets.map((target) => {
        const state = describeState(target);
        return (
          <li
            className="flex flex-wrap items-center gap-x-2 gap-y-1"
            key={target.profile}
          >
            <Link
              className="text-primary hover:underline"
              href={`/deploy/apps/${target.appId}/${target.environmentId}/${target.profile}`}
            >
              {target.profile}
            </Link>
            <span className="font-mono text-xs">{target.version}</span>
            <Badge variant={state.variant}>{state.label}</Badge>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 「全部集群」时的应用列表：一行一个应用，一列一个集群，
 * 一眼看出每个应用在哪些集群上、各是什么版本和状态。
 */
export function AppsMatrix({ clusters, rows }: AppsMatrixProps) {
  const apps = [...new Set(rows.map((row) => row.appId))].sort();
  if (apps.length === 0) {
    return null;
  }

  return (
    <div className="mb-8 overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>应用</TableHead>
            {clusters.map((cluster) => (
              <TableHead key={cluster.id}>
                <Link
                  className="hover:underline"
                  href={`/deploy/apps?env=${encodeURIComponent(cluster.id)}`}
                >
                  {cluster.id}
                </Link>
                {!cluster.online && (
                  <span className="ml-1 font-normal text-muted-foreground text-xs">
                    离线
                  </span>
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {apps.map((appId) => (
            <TableRow key={appId}>
              <TableCell className="align-top font-medium">{appId}</TableCell>
              {clusters.map((cluster) => (
                <TableCell className="align-top" key={cluster.id}>
                  <ClusterCell
                    targets={rows.filter(
                      (row) =>
                        row.appId === appId && row.environmentId === cluster.id
                    )}
                  />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
