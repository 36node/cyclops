/**
 * 本地验证多集群界面用：直接向 Prometheus 的 remote write 接口写一组假的节点指标。
 * 不经过网关，所以集群标签可以随便填，也可以不带（模拟管理集群自己采集的数据）。
 *
 *   tsx scripts/e2e-seed.ts <Prometheus 地址> <cluster 标签，- 表示不带> <节点数> [kube]
 *
 * 加 kube 时同时写 kube-state-metrics 的指标（节点就绪状态、Pod、requests），
 * 不加时只有 node-exporter 的指标（和经网关上报的集群一样）。
 * 样本回填最近 6 分钟，rate() 立刻有值；数据 5 分钟后过期，要再看就再跑一次。
 * 不带集群标签写进去的数据过期之前，tools/e2e/5-observability.sh 里「cluster 标签不能为空」的检查会失败，等 5 分钟再跑。
 */
import protobuf from "protobufjs";
import { compress } from "snappyjs";

const root = protobuf.parse(`
syntax = "proto3";
message Label { string name = 1; string value = 2; }
message Sample { double value = 1; int64 timestamp = 2; }
message TimeSeries { repeated Label labels = 1; repeated Sample samples = 2; }
message WriteRequest { repeated TimeSeries timeseries = 1; }
`).root;

const [endpoint, clusterArg, countArg, kubeArg] = process.argv.slice(2);
const nodeCount = Number(countArg);
if (!(endpoint && clusterArg && nodeCount > 0)) {
  console.error("usage: e2e-seed.ts <prometheus> <cluster|-> <节点数> [kube]");
  process.exit(2);
}
const cluster = clusterArg === "-" ? undefined : clusterArg;
const withKube = kubeArg === "kube";
const prefix = cluster ?? "mgmt";

const STEP_MS = 30_000;
const STEPS = 12;
const now = Date.now();
const times = Array.from(
  { length: STEPS + 1 },
  (_, index) => now - (STEPS - index) * STEP_MS
);

type Series = { labels: Record<string, string>; value: (t: number) => number };
const series: Series[] = [];

function add(
  name: string,
  labels: Record<string, string>,
  value: number | ((t: number) => number)
) {
  series.push({
    labels: { __name__: name, ...(cluster && { cluster }), ...labels },
    value: typeof value === "number" ? () => value : value,
  });
}

const GIB = 1024 ** 3;
const CORES = 4;

for (let index = 1; index <= nodeCount; index += 1) {
  const node = `${prefix}-node-${index}`;
  const ip = `10.${cluster ? 20 : 10}.0.${index}`;
  const exporter = { instance: `${ip}:9100`, job: "node-exporter" };
  // 每个节点的使用率不一样，页面上能看出区别
  const busy = 0.15 + 0.2 * index;

  add("node_uname_info", { ...exporter, nodename: node }, 1);
  add(
    "node_boot_time_seconds",
    exporter,
    Math.floor(now / 1000) - 86_400 * index
  );
  add("node_memory_MemTotal_bytes", exporter, 16 * GIB);
  add("node_memory_MemAvailable_bytes", exporter, 16 * GIB * (1 - busy));
  const disk = {
    ...exporter,
    fstype: "ext4",
    mountpoint: "/",
    device: "/dev/sda1",
  };
  add("node_filesystem_size_bytes", disk, 200 * GIB);
  add("node_filesystem_avail_bytes", disk, 200 * GIB * (1 - busy));
  for (let cpu = 0; cpu < CORES; cpu += 1) {
    add(
      "node_cpu_seconds_total",
      { ...exporter, cpu: `${cpu}`, mode: "idle" },
      // 按绝对时间算，重复运行时计数器接着涨，不会出现回退
      (t) => (t / 1000) * (1 - busy)
    );
  }

  if (withKube) {
    const ksm = { job: "kube-state-metrics" };
    add("kube_node_info", { ...ksm, node, internal_ip: ip }, 1);
    add(
      "kube_node_status_condition",
      { ...ksm, node, condition: "Ready", status: "true" },
      1
    );
    add(
      "kube_node_created",
      { ...ksm, node },
      Math.floor(now / 1000) - 86_400 * 30
    );
    add(
      "kube_node_status_allocatable",
      { ...ksm, node, resource: "cpu" },
      CORES - 0.5
    );
    add(
      "kube_node_status_allocatable",
      { ...ksm, node, resource: "memory" },
      15 * GIB
    );
    for (let pod = 1; pod <= 5; pod += 1) {
      const workload = {
        ...ksm,
        namespace: "default",
        pod: `app-${index}-${pod}`,
      };
      add("kube_pod_status_phase", { ...workload, phase: "Running" }, 1);
      add(
        "kube_pod_container_resource_requests",
        { ...workload, container: "app", resource: "cpu" },
        0.25
      );
      add(
        "kube_pod_container_resource_requests",
        { ...workload, container: "app", resource: "memory" },
        GIB / 2
      );
    }
  }
}

const message = root.lookupType("WriteRequest");

function push(timestamps: number[]) {
  const body = message
    .encode(
      message.fromObject({
        timeseries: series.map((item) => ({
          // remote write 要求标签按名字排序
          labels: Object.entries(item.labels)
            .sort(([left], [right]) => (left < right ? -1 : 1))
            .map(([name, value]) => ({ name, value })),
          samples: timestamps.map((timestamp) => ({
            value: item.value(timestamp),
            timestamp,
          })),
        })),
      })
    )
    .finish();
  return fetch(`${endpoint}/api/v1/write`, {
    method: "POST",
    headers: {
      "content-type": "application/x-protobuf",
      "content-encoding": "snappy",
      "x-prometheus-remote-write-version": "0.1.0",
    },
    body: Buffer.from(compress(body)),
  });
}

let sent = times;
let response = await push(sent);
if (response.status === 400) {
  // 刚跑过一次：回填的时间段里已经有样本了，只补当前这一个点
  sent = [now];
  response = await push(sent);
}
console.log(
  `${response.status} ${cluster ?? "（无集群标签）"}: ${series.length} 条序列 × ${sent.length} 个样本`
);
if (!response.ok) {
  console.error(await response.text());
  process.exit(1);
}
