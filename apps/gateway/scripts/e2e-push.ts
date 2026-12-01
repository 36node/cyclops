/**
 * e2e 用：用某个环境的凭证向网关推一条指标或一行日志，标签里的 cluster 可以随便填，
 * 用来验证网关会按凭证改写它。输出网关返回的 HTTP 状态码。
 *
 *   tsx scripts/e2e-push.ts metric <网关地址> <用户名> <密码> <指标名> <声称的 cluster>
 *   tsx scripts/e2e-push.ts log    <网关地址> <用户名> <密码> <job> <声称的 cluster>
 */
import protobuf from "protobufjs";
import { compress } from "snappyjs";

const root = protobuf.parse(`
syntax = "proto3";
message Label { string name = 1; string value = 2; }
message Sample { double value = 1; int64 timestamp = 2; }
message TimeSeries { repeated Label labels = 1; repeated Sample samples = 2; }
message WriteRequest { repeated TimeSeries timeseries = 1; }
message Timestamp { int64 seconds = 1; int32 nanos = 2; }
message Entry { Timestamp timestamp = 1; string line = 2; }
message Stream { string labels = 1; repeated Entry entries = 2; }
message PushRequest { repeated Stream streams = 1; }
`).root;

const [kind, gateway, username, password, name, cluster] =
  process.argv.slice(2);
if (!(kind && gateway && username && password && name && cluster)) {
  console.error(
    "usage: e2e-push.ts <metric|log> <gateway> <user> <password> <name> <cluster>"
  );
  process.exit(2);
}

function encode(type: string, value: Record<string, unknown>): Uint8Array {
  const message = root.lookupType(type);
  return message.encode(message.fromObject(value)).finish();
}

const now = Date.now();
const body =
  kind === "metric"
    ? encode("WriteRequest", {
        timeseries: [
          {
            labels: [
              { name: "__name__", value: name },
              { name: "cluster", value: cluster },
            ],
            samples: [{ value: 1, timestamp: now }],
          },
        ],
      })
    : encode("PushRequest", {
        streams: [
          {
            labels: `{cluster="${cluster}", job="${name}"}`,
            entries: [
              {
                timestamp: { seconds: Math.floor(now / 1000), nanos: 0 },
                line: `spoof test from ${username}`,
              },
            ],
          },
        ],
      });

const response = await fetch(
  `${gateway}${kind === "metric" ? "/api/v1/write" : "/loki/api/v1/push"}`,
  {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
      "content-type": "application/x-protobuf",
      "content-encoding": "snappy",
      "x-prometheus-remote-write-version": "0.1.0",
    },
    body: Buffer.from(compress(body)),
  }
);
console.log(response.status);
