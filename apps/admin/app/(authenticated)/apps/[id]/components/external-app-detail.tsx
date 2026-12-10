import type { AppDetail } from "@repo/services/deploy";

import { Tag } from "@/components/design/tag";
import { APP_STATUS, formatTime } from "@/features/apps";

/** An observation view intentionally has no deployment, Secret or workload mutation controls. */
export function ExternalAppDetail({ app }: { app: AppDetail }) {
  const status = APP_STATUS[app.status];
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="font-semibold text-2xl">{app.name}</h1>
          <Tag tone={status.tone}>{status.label}</Tag>
          <Tag tone="neutral">外部管理 · 只读</Tag>
        </div>
        <p className="mt-2 text-muted-foreground text-sm">
          {app.environmentId} / {app.namespace} · Release {app.release}
        </p>
        <p className="mt-3 text-sm">
          部署、升级和删除由现有控制端负责。此处只展示 agent
          查询到的实际运行状态，不接管应用。
        </p>
      </div>
      <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-3">
        <div>
          <p className="text-muted-foreground text-sm">实际 Chart 版本</p>
          <p>{app.chartVersion ?? "等待状态上报"}</p>
        </div>
        <div>
          <p className="text-muted-foreground text-sm">Helm revision</p>
          <p>{app.live?.revision ?? "—"}</p>
        </div>
        <div>
          <p className="text-muted-foreground text-sm">最近状态</p>
          <p>{app.liveAt ? formatTime(app.liveAt) : "尚未收到"}</p>
        </div>
      </div>
      <p className="text-muted-foreground text-sm">{app.statusNote}</p>
      {app.live?.workloads.map((workload) => (
        <section className="rounded-lg border p-4" key={workload.name}>
          <h2 className="font-medium">{workload.name}</h2>
          <p className="mt-1 text-muted-foreground text-sm">
            {workload.kind} · {workload.ready}/{workload.desired} 就绪
          </p>
          <ul className="mt-3 space-y-2 text-sm">
            {workload.instances.map((instance) => (
              <li className="flex flex-wrap gap-x-4" key={instance.name}>
                <span>{instance.name}</span>
                <span>{instance.status}</span>
                <span>{instance.ready ? "就绪" : "未就绪"}</span>
                <span>重启 {instance.restarts} 次</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
