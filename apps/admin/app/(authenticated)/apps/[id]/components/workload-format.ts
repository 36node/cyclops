import type { Workload } from "@repo/services/deploy";

import type { TagTone } from "@/components/design/tag";

type Instance = Workload["instances"][number];

const EVERY_MINUTES = /^\*\/(\d+) \* \* \* \*$/;
const EVERY_HOURS = /^(\d+) \*\/(\d+) \* \* \*$/;
const HOURLY = /^(\d+) \* \* \* \*$/;
const DAILY = /^(\d+) (\d+) \* \* \*$/;
const DONE = /^(completed|succeeded)$/i;
const IN_PROGRESS = /^(running|pending|containercreating|podinitializing)$/i;
const BROKEN = /(error|failed|backoff|oomkilled|evicted|errimagepull)/i;

const INSTANCE_STATUS: Record<string, string> = {
  running: "运行中",
  pending: "等待中",
  completed: "已完成",
  succeeded: "已完成",
  failed: "出错",
  error: "出错",
  exited: "已退出",
  terminating: "停止中",
  containercreating: "创建中",
  podinitializing: "初始化中",
  crashloopbackoff: "反复崩溃",
  imagepullbackoff: "镜像拉不下来",
  errimagepull: "镜像拉不下来",
  createcontainerconfigerror: "容器配置有问题",
  oomkilled: "内存超限被杀",
  evicted: "被驱逐",
  unknown: "未知",
};

const pad = (value: string) => value.padStart(2, "0");

/** 常见的 cron 表达式换成人话；认不出来的原样显示 */
export function describeSchedule(schedule: string | undefined): string {
  if (!schedule) {
    return "";
  }
  const text = schedule.trim();
  const minutes = EVERY_MINUTES.exec(text);
  if (minutes) {
    return `每 ${minutes[1]} 分钟`;
  }
  const hours = EVERY_HOURS.exec(text);
  if (hours) {
    return `每 ${hours[2]} 小时`;
  }
  if (HOURLY.test(text)) {
    return "每小时";
  }
  const daily = DAILY.exec(text);
  if (daily?.[1] && daily[2]) {
    return `每天 ${pad(daily[2])}:${pad(daily[1])}`;
  }
  return text;
}

export function isCronJob(workload: Workload): boolean {
  return workload.kind === "CronJob";
}

/** 服务名后面的灰字：类型和实例数；定时任务写执行周期 */
export function describeWorkload(workload: Workload): string {
  if (isCronJob(workload)) {
    const schedule = describeSchedule(workload.schedule);
    return schedule ? `定时任务 · ${schedule}` : "定时任务";
  }
  return `${workload.kind} · ${workload.instances.length} 个实例`;
}

/** 实例里启动得最晚的那个 */
function latestInstance(workload: Workload): Instance | undefined {
  return [...workload.instances].sort((left, right) =>
    (right.startedAt ?? "").localeCompare(left.startedAt ?? "")
  )[0];
}

function cronJobStatus(workload: Workload): { label: string; tone: TagTone } {
  if (workload.suspended) {
    return { label: "已暂停", tone: "neutral" };
  }
  // 上一次执行的结果从它留下的实例看；实例已经被清掉就不知道
  const last = latestInstance(workload);
  if (!last) {
    return { label: "等待执行", tone: "neutral" };
  }
  if (DONE.test(last.status)) {
    return { label: "上次成功", tone: "ok" };
  }
  if (BROKEN.test(last.status)) {
    return { label: "上次失败", tone: "bad" };
  }
  if (IN_PROGRESS.test(last.status)) {
    return { label: "执行中", tone: "neutral" };
  }
  // 认不出的状态不猜结果，原样写出来
  return { label: instanceStatusLabel(last.status), tone: "neutral" };
}

/** 服务有没有被停掉（副本数为 0） */
export function isStopped(workload: Workload): boolean {
  return (
    workload.desired === 0 ||
    (workload.kind === "Service" && workload.ready === 0)
  );
}

export function workloadStatus(workload: Workload): {
  label: string;
  tone: TagTone;
} {
  if (isCronJob(workload)) {
    return cronJobStatus(workload);
  }
  if (workload.desired === 0) {
    return { label: "已停止", tone: "neutral" };
  }
  return {
    label: `${workload.ready}/${workload.desired} 就绪`,
    tone: workload.ready >= workload.desired ? "ok" : "warn",
  };
}

export function workloadRestarts(workload: Workload): number {
  return workload.instances.reduce((sum, item) => sum + item.restarts, 0);
}

export function workloadStartedAt(workload: Workload): string | undefined {
  return latestInstance(workload)?.startedAt;
}

/** agent 上报的英文状态换成中文；不认识的原样显示 */
export function instanceStatusLabel(status: string): string {
  return INSTANCE_STATUS[status.toLowerCase()] ?? status;
}

/** 实例状态前面的圆点颜色 */
export function instanceDotClass(instance: Instance): string {
  if (DONE.test(instance.status)) {
    return "bg-neutral-400";
  }
  if (instance.ready) {
    return "bg-green-600";
  }
  return BROKEN.test(instance.status) ? "bg-red-600" : "bg-amber-500";
}
