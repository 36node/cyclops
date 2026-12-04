"use client";

import { Badge } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { useEffect, useState } from "react";

import { formatTime } from "@/features/apps";
import { appAlertsAction } from "@/features/apps/action";

type AlertsResult = Awaited<ReturnType<typeof appAlertsAction>>;
type AppAlert = Extract<AlertsResult, { success: true }>["data"][number];

const REFRESH_MS = 30_000;

export function AlertsPanel({ appId }: { appId: string }) {
  const [alerts, setAlerts] = useState<AppAlert[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      const result = await appAlertsAction(appId);
      if (stopped) {
        return;
      }
      if (result.success) {
        setAlerts(result.data);
        setError(null);
      } else {
        setError(result.error.message);
      }
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [appId]);

  return (
    <div>
      <p className="text-muted-foreground text-sm">
        只显示和这个应用有关的警报。节点、存储这类集群级的警报由平台运维处理，不在这里显示。
      </p>
      <div className="mt-3 rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>规则</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>说明</TableHead>
              <TableHead>开始时间</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(alerts ?? []).map((alert) => (
              <TableRow key={alert.id}>
                <TableCell className="font-medium">{alert.name}</TableCell>
                <TableCell>
                  <Badge
                    variant={
                      alert.status === "ALERTING" ? "destructive" : "outline"
                    }
                  >
                    {alert.statusLabel}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-md whitespace-normal text-sm">
                  {alert.content ?? "—"}
                </TableCell>
                <TableCell className="text-sm">
                  {formatTime(alert.occurredAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {error && (
          <div className="px-6 py-10 text-center text-muted-foreground text-sm">
            警报没查出来：{error}
          </div>
        )}
        {!error && alerts?.length === 0 && (
          <div className="px-6 py-10 text-center text-muted-foreground text-sm">
            现在没有和这个应用有关的警报。
          </div>
        )}
        {!(error || alerts) && (
          <div className="px-6 py-10 text-center text-muted-foreground text-sm">
            加载中…
          </div>
        )}
      </div>
    </div>
  );
}
