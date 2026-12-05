import type { AppSummary } from "@repo/services/deploy";
import { cn } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import Link from "next/link";

import {
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { APP_STATUS, appStatusLabel } from "@/features/apps";
import { MONO_SM } from "@/features/clusters";
import { NoData } from "./data-note";

/** 「应用」tab：这个集群上全部命名空间里的应用 */
export function AppsTab({ apps }: { apps: AppSummary[] }) {
  return (
    <div className={TABLE_FRAME}>
      <Table className="min-w-[720px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(TH, TABLE_FIRST)}>应用</TableHead>
            <TableHead className={TH}>状态</TableHead>
            <TableHead className={TH}>Chart 与版本</TableHead>
            <TableHead className={TH}>命名空间</TableHead>
            <TableHead className={TH}>CPU</TableHead>
            <TableHead className={TH}>内存</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {apps.map((app) => (
            <TableRow className={TABLE_ROW} key={app.id}>
              <TableCell className={cn(TD, TABLE_FIRST)}>
                <Link
                  className="font-semibold hover:underline"
                  href={`/apps/${app.id}`}
                >
                  {app.name}
                </Link>
                <div className="font-mono text-muted-foreground text-xs">
                  {app.id}
                </div>
              </TableCell>
              <TableCell className={TD}>
                <Tag tone={APP_STATUS[app.status].tone}>
                  {appStatusLabel(app)}
                </Tag>
              </TableCell>
              <TableCell className={TD}>
                {app.chartName} {app.chartVersion ?? "—"}
              </TableCell>
              <TableCell className={cn(TD, MONO_SM)}>{app.namespace}</TableCell>
              <TableCell className={TD}>
                <NoData />
              </TableCell>
              <TableCell className={TD}>
                <NoData />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {apps.length === 0 && (
        <div className="border-t px-6 py-10 text-center text-muted-foreground text-sm">
          这个集群上还没有在界面里创建的应用。
        </div>
      )}
    </div>
  );
}
